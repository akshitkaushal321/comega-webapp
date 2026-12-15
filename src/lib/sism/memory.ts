/**
 * SISM · System 2 — Memory System
 *
 * Persistent, consent-aware memory backed by Supabase. All reads/writes use the
 * authenticated user's JWT, so RLS is the isolation boundary. When no token is
 * available (guests/offline) the system degrades explicitly instead of
 * pretending a memory exists.
 *
 * Tables (see src/lib/sism/migrations/20261212_create_sism_memory.sql):
 * - sism_memory_preferences  (one row per user)
 * - sism_memory_facts        (explicitly consented facts)
 * - sism_conversation_summaries
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  MemorySystem,
  SISMConsentedFact,
  SISMMemorySnapshot,
  SISMUserContext,
} from "@/types/sism";
import { createUserSupabaseClient } from "../server-supabase.ts";
import { loadComegaEvents } from "../cpie/event-store.ts";
import { computeLearningInsights } from "../cpie/learning-insights.ts";

interface MemoryRow {
  id: string;
  user_id: string;
  key: string;
  value: string;
  source: string;
  consent_at: string;
  confirmed_at: string | null;
  created_at: string;
  expires_at: string | null;
}

interface PreferenceRow {
  preferences: Record<string, string | number | boolean> | null;
}

interface SummaryRow {
  conversation_id: string;
  summary: string;
  updated_at: string;
}

/** Per-user context assembled from existing tables — never duplicated, never fabricated. */
export interface UserContextRaw {
  profile?: { name?: string };
  goals?: { preparingFor?: string; dailyGoal?: string; subjects?: string; level?: string };
  subjects: Array<{ title: string; code?: string }>;
  recentDocuments: Array<{ filename: string; subjectTitle: string }>;
  recentNotes: Array<{ title: string; type: string }>;
  studyActivity?: {
    activeMinutes30d: number;
    sessions30d: number;
    topSubject?: string;
  };
  assessments?: {
    averageScore?: number;
    strengths: string[];
    weaknesses: string[];
  };
  recentTopics?: string[];
  recentConversations: Array<{ title: string; updatedAt: string }>;
}

const MAX_USER_CONTEXT_CHARS = 1_500;

function capText(text: string, budget: number): string {
  if (!text) return "";
  return text.length > budget ? `${text.slice(0, budget - 1)}…` : text;
}

export interface UserContextRelevance {
  query?: string;
  subjectTitle?: string;
}

function relevanceTerms(relevance?: UserContextRelevance): string[] {
  const text = `${relevance?.subjectTitle || ""} ${relevance?.query || ""}`.toLowerCase();
  return (text.match(/[a-z0-9][a-z0-9+#.-]{2,}/g) || []).slice(0, 20);
}

function relevanceScore(text: string, terms: string[]): number {
  if (!terms.length) return 0;
  const haystack = text.toLowerCase();
  return terms.reduce((score, term) => score + (haystack.includes(term) ? 1 : 0), 0);
}

function byRelevance<T>(items: T[], terms: string[], textOf: (item: T) => string): T[] {
  if (!terms.length) return items;
  return items
    .map((item, index) => ({ item, index, score: relevanceScore(textOf(item), terms) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((entry) => entry.item);
}

/**
 * Builds a compact, omit-empty prompt block from raw user context.
 * Sections are emitted in priority order (identity/goals, current-question
 * matches, assessments, activity, then general inventory) so the 1,500-char
 * cap truncates low-priority inventory first, never the relevant signals.
 */
export function buildUserContextText(raw: UserContextRaw, relevance?: UserContextRelevance): string {
  const lines: string[] = [];
  const terms = relevanceTerms(relevance);

  if (raw.profile?.name) lines.push(`Student name: ${raw.profile.name}.`);
  const goalBits = [
    raw.goals?.preparingFor ? `preparing for ${raw.goals.preparingFor}` : "",
    raw.goals?.dailyGoal ? `daily goal: ${raw.goals.dailyGoal}` : "",
  ].filter(Boolean);
  if (goalBits.length) lines.push(`Goals: ${goalBits.join("; ")}.`);
  const onboardingBits = [
    raw.goals?.level ? `learning level: ${raw.goals.level}` : "",
    raw.goals?.subjects ? `interested in: ${raw.goals.subjects}` : "",
  ].filter(Boolean);
  if (onboardingBits.length) lines.push(`Onboarding: ${onboardingBits.join("; ")}.`);

  const matchedWeaknesses = byRelevance(raw.assessments?.weaknesses || [], terms, (t) => t);
  const matchedStrengths = byRelevance(raw.assessments?.strengths || [], terms, (t) => t);
  const matchedDocs = byRelevance(raw.recentDocuments, terms, (d) => `${d.filename} ${d.subjectTitle}`);
  const matchedNotes = byRelevance(raw.recentNotes, terms, (n) => `${n.title} ${n.type}`);
  const matchedSubjects = byRelevance(raw.subjects, terms, (s) => `${s.title} ${s.code || ""}`);

  if (matchedDocs.some((d) => relevanceScore(`${d.filename} ${d.subjectTitle}`, terms) > 0)) {
    lines.push(
      `Relevant documents: ${matchedDocs
        .filter((d) => relevanceScore(`${d.filename} ${d.subjectTitle}`, terms) > 0)
        .slice(0, 4)
        .map((d) => `${d.filename}${d.subjectTitle ? ` [${d.subjectTitle}]` : ""}`)
        .join(", ")}.`
    );
  }
  if (matchedWeaknesses.some((t) => relevanceScore(t, terms) > 0)) {
    lines.push(`Weak topics relevant now: ${matchedWeaknesses.filter((t) => relevanceScore(t, terms) > 0).slice(0, 4).join(", ")}.`);
  }
  if (matchedStrengths.some((t) => relevanceScore(t, terms) > 0)) {
    lines.push(`Strong topics relevant now: ${matchedStrengths.filter((t) => relevanceScore(t, terms) > 0).slice(0, 4).join(", ")}.`);
  }
  if (matchedNotes.some((n) => relevanceScore(`${n.title} ${n.type}`, terms) > 0)) {
    lines.push(
      `Relevant notes: ${matchedNotes
        .filter((n) => relevanceScore(`${n.title} ${n.type}`, terms) > 0)
        .slice(0, 3)
        .map((n) => `${n.title}${n.type ? ` [${n.type}]` : ""}`)
        .join(", ")}.`
    );
  }

  if (raw.assessments) {
    if (raw.assessments.averageScore != null) {
      lines.push(`Average quiz score: ${Math.round(raw.assessments.averageScore)}%.`);
    }
    if (raw.assessments.weaknesses.length) {
      lines.push(`Weak topics: ${raw.assessments.weaknesses.slice(0, 6).join(", ")}.`);
    }
    if (raw.assessments.strengths.length) {
      lines.push(`Strong topics: ${raw.assessments.strengths.slice(0, 6).join(", ")}.`);
    }
  }

  if (raw.studyActivity) {
    lines.push(
      `Study activity (30d): ${raw.studyActivity.activeMinutes30d} active minutes across ${raw.studyActivity.sessions30d} sessions${
        raw.studyActivity.topSubject ? `, most active in ${raw.studyActivity.topSubject}` : ""
      }.`
    );
  }

  if (matchedSubjects.length) {
    lines.push(
      `Subjects: ${matchedSubjects
        .slice(0, 6)
        .map((s) => `${s.title}${s.code ? ` (${s.code})` : ""}`)
        .join(", ")}.`
    );
  }

  if (raw.recentDocuments.length) {
    lines.push(
      `Recent documents: ${matchedDocs
        .slice(0, 6)
        .map((d) => `${d.filename}${d.subjectTitle ? ` [${d.subjectTitle}]` : ""}`)
        .join(", ")}.`
    );
  }

  if (raw.recentNotes.length) {
    lines.push(
      `Recent notes: ${matchedNotes
        .slice(0, 4)
        .map((n) => `${n.title}${n.type ? ` [${n.type}]` : ""}`)
        .join(", ")}.`
    );
  }

  if (raw.recentTopics?.length) {
    lines.push(`Recently studied topics: ${raw.recentTopics.slice(0, 5).join(", ")}.`);
  }

  if (raw.recentConversations.length) {
    lines.push(
      `Recent chats: ${raw.recentConversations
        .slice(0, 3)
        .map((c) => `${c.title} (${String(c.updatedAt).slice(0, 10)})`)
        .join(", ")}.`
    );
  }

  const joined = lines.join(" ");
  return capText(joined, MAX_USER_CONTEXT_CHARS);
}

/** Formats raw context into a typed snapshot (tests can assert structure without Supabase). */
export function buildUserContextSnapshot(raw: UserContextRaw): SISMUserContext {
  return {
    profile: raw.profile,
    goals: raw.goals,
    subjects: raw.subjects,
    recentDocuments: raw.recentDocuments,
    recentNotes: raw.recentNotes,
    studyActivity: raw.studyActivity,
    assessments: raw.assessments,
    recentTopics: raw.recentTopics,
    recentConversations: raw.recentConversations,
  };
}

export interface MemorySystemOptions {
  accessToken?: string;
  client?: SupabaseClient;
}

function newId(): string {
  const cryptoRef = globalThis.crypto as Crypto | undefined;
  return cryptoRef?.randomUUID?.() || `fact-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function termsOf(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9][a-z0-9+#.-]{2,}/g) || []).slice(0, 16);
}

function relevantFacts(facts: SISMConsentedFact[], query: string): SISMConsentedFact[] {
  const terms = termsOf(query);
  if (!terms.length) return facts.slice(-3);
  return facts
    .filter((fact) => {
      const haystack = `${fact.key} ${fact.value}`.toLowerCase();
      return terms.some((term) => haystack.includes(term));
    })
    .slice(-3);
}

function rowToFact(row: MemoryRow): SISMConsentedFact {
  return {
    id: row.id,
    userId: row.user_id,
    key: row.key,
    value: row.value,
    source: "explicit",
    consentAt: row.consent_at,
    confirmedAt: row.confirmed_at ?? undefined,
    createdAt: row.created_at,
    expiresAt: row.expires_at ?? undefined,
  };
}

function unavailable(): SISMMemorySnapshot {
  return {
    preferences: {},
    summaries: [],
    consentedFacts: [],
    degraded: "memory_unavailable",
  };
}

/** Assembles real, user-scoped app data from existing tables for the tutor prompt. */
export async function recallUserContext(
  client: SupabaseClient,
  userId: string,
  conversationId: string,
  relevance?: UserContextRelevance & { subjectId?: string }
): Promise<UserContextRaw> {
  void conversationId;
  const raw: UserContextRaw = {
    subjects: [],
    recentDocuments: [],
    recentNotes: [],
    recentConversations: [],
  };

  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

  // Run all 7 independent user-context queries in parallel instead of sequentially.
  const [
    profileRes,
    subjectsRes,
    docsRes,
    notesRes,
    sessionsRes,
    eventsRes,
    conversationsRes,
  ] = await Promise.allSettled([
    client.from("profiles").select("full_name").eq("id", userId).maybeSingle(),
    client.from("subjects").select("id,title,code").eq("user_id", userId).order("created_at", { ascending: false }).limit(8),
    client.from("study_documents").select("filename,subject_id, subjects!inner(title)").eq("user_id", userId).order("created_at", { ascending: false }).limit(8),
    client.from("study_notes").select("title,type,subject_id").eq("user_id", userId).order("created_at", { ascending: false }).limit(5),
    client.from("study_sessions").select("active_seconds,subject_id,status").eq("user_id", userId).eq("status", "completed").gte("started_at", thirtyDaysAgo),
    loadComegaEvents(client, userId, 200),
    client.from("conversations").select("title,updated_at").eq("user_id", userId).order("updated_at", { ascending: false }).limit(3),
  ]);

  if (profileRes.status === "fulfilled" && profileRes.value.data?.full_name) {
    raw.profile = { name: String(profileRes.value.data.full_name) };
  }

  const subjectRows = (subjectsRes.status === "fulfilled" ? subjectsRes.value.data : null) ?? [];
  const subjectTitleById = new Map<string, string>();
  for (const s of subjectRows) {
    if (s.id && s.title) subjectTitleById.set(s.id, s.title);
  }
  const orderedSubjects = relevance?.subjectId
    ? [...subjectRows.filter((s) => s.id === relevance.subjectId), ...subjectRows.filter((s) => s.id !== relevance.subjectId)]
    : subjectRows;
  raw.subjects = orderedSubjects.map((s) => ({
    title: s.title,
    code: s.code ?? undefined,
  }));

  const docRows = (docsRes.status === "fulfilled" ? docsRes.value.data : null) ?? [];
  const orderedDocs = relevance?.subjectId
    ? [...docRows.filter((d) => d.subject_id === relevance.subjectId), ...docRows.filter((d) => d.subject_id !== relevance.subjectId)]
    : docRows;
  raw.recentDocuments = orderedDocs.map((d) => ({
    filename: d.filename,
    subjectTitle: (d.subjects as Array<{ title: string }> | null)?.[0]?.title ?? "General",
  }));

  const noteRows = (notesRes.status === "fulfilled" ? notesRes.value.data : null) ?? [];
  const orderedNotes = relevance?.subjectId
    ? [...noteRows.filter((n) => n.subject_id === relevance.subjectId), ...noteRows.filter((n) => n.subject_id !== relevance.subjectId)]
    : noteRows;
  raw.recentNotes = orderedNotes.map((n) => ({
    title: n.title,
    type: n.type ?? "note",
  }));

  if (sessionsRes.status === "fulfilled") {
    const sessionList = sessionsRes.value.data ?? [];
    const totalSeconds = sessionList.reduce((sum, s) => sum + Number(s.active_seconds || 0), 0);
    raw.studyActivity = {
      activeMinutes30d: Math.floor(totalSeconds / 60),
      sessions30d: sessionList.length,
    };
    const subjectCounts = new Map<string, number>();
    for (const s of sessionList) {
      if (s.subject_id) subjectCounts.set(s.subject_id, (subjectCounts.get(s.subject_id) || 0) + 1);
    }
    const topSubjectId = [...subjectCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    if (topSubjectId) {
      const cachedTitle = subjectTitleById.get(topSubjectId);
      if (cachedTitle) {
        raw.studyActivity.topSubject = cachedTitle;
      } else {
        try {
          const { data: topSubject } = await client.from("subjects").select("title").eq("id", topSubjectId).maybeSingle();
          if (topSubject?.title) raw.studyActivity.topSubject = topSubject.title;
        } catch {
          // Omit top subject on failure.
        }
      }
    }
  } else {
    raw.studyActivity = { activeMinutes30d: 0, sessions30d: 0 };
  }

  if (eventsRes.status === "fulfilled") {
    const events = eventsRes.value.ok ? eventsRes.value.events : [];
    const completedEvents = events.filter((e) => e.type === "assessment_completed");
    const strengths: string[] = [];
    const weaknesses: string[] = [];
    let totalScore = 0;
    let scoreCount = 0;
    for (const event of completedEvents) {
      const meta = event.metadata ?? {};
      if (typeof meta.score === "number") {
        totalScore += meta.score;
        scoreCount += 1;
      }
      const topics = Array.isArray(meta.weakTopics)
        ? meta.weakTopics.filter((t): t is string => typeof t === "string")
        : [];
      for (const t of topics) weaknesses.push(t);
      if (meta.strengthTopics && Array.isArray(meta.strengthTopics)) {
        for (const t of meta.strengthTopics.filter((t): t is string => typeof t === "string")) strengths.push(t);
      }
    }
    raw.assessments = {
      averageScore: scoreCount > 0 ? totalScore / scoreCount : undefined,
      strengths: [...new Set(strengths)].slice(0, 6),
      weaknesses: [...new Set(weaknesses)].slice(0, 6),
    };
    if (raw.assessments.strengths.length === 0 && raw.assessments.weaknesses.length === 0) {
      const insights = computeLearningInsights({ events: completedEvents });
      raw.assessments = {
        averageScore: undefined,
        strengths: insights.strengths.map((s) => s.topic),
        weaknesses: insights.weaknesses.map((w) => w.topic),
      };
    }
  } else {
    raw.assessments = { strengths: [], weaknesses: [] };
  }

  if (raw.assessments) {
    const topics = [...raw.assessments.weaknesses, ...raw.assessments.strengths].filter(Boolean);
    if (topics.length) raw.recentTopics = [...new Set(topics)].slice(0, 5);
  }

  if (conversationsRes.status === "fulfilled") {
    raw.recentConversations = (conversationsRes.value.data ?? []).map((c) => ({
      title: c.title,
      updatedAt: c.updated_at,
    }));
  }

  return raw;
}

interface CachedMemoryRaw {
  facts: SISMConsentedFact[];
  preferences: Record<string, string | number | boolean>;
  summaries: Array<{ conversationId: string; summary: string; updatedAt: string }>;
  memoryTableDegraded: boolean;
  userContextRaw?: UserContextRaw;
  expiresAt: number;
}

const MEMORY_CACHE_TTL_MS = 45_000;
const MEMORY_CACHE_MAX = 128;
const userMemoryCache = new Map<string, CachedMemoryRaw>();

export function invalidateUserMemoryCache(userId: string): void {
  for (const key of userMemoryCache.keys()) {
    if (key.startsWith(`${userId}:`)) {
      userMemoryCache.delete(key);
    }
  }
}

export function createMemorySystem(options: MemorySystemOptions = {}): MemorySystem {
  const client =
    options.client ?? (options.accessToken ? createUserSupabaseClient(options.accessToken) : null);
  // Only cache for live accessToken-backed requests (never for injected test mock clients).
  const canUseCache = Boolean(options.accessToken && !options.client);

  return {
    async recall({
      userId,
      conversationId,
      query,
      maxItems,
      // Default to true: server-side consent (stored in sism_memory_preferences)
      // is the authoritative gate, not the client flag. When no server row
      // exists yet, the client's allowDataPersonalization is honoured via
      // includeUserContext passed by the tutor route.
      includeUserContext = true,
      subjectId,
      subjectTitle,
    }): Promise<SISMMemorySnapshot> {
      if (!userId || !client) return unavailable();

      const cacheKey = `${userId}:${subjectId || ""}`;
      const cached = canUseCache ? userMemoryCache.get(cacheKey) : undefined;
      if (cached && cached.expiresAt > Date.now()) {
        const consentDenied = cached.preferences.allowDataPersonalization === false;
        const effectiveIncludeUserContext = includeUserContext && !consentDenied;
        const snapshot: SISMMemorySnapshot = {
          preferences: cached.preferences,
          summaries: cached.summaries,
          consentedFacts: consentDenied ? [] : relevantFacts(cached.facts, query).slice(0, maxItems),
          degraded: cached.memoryTableDegraded || cached.facts.length === 0 ? "memory_unavailable" : undefined,
        };
        if (effectiveIncludeUserContext && conversationId && cached.userContextRaw) {
          snapshot.userContext = buildUserContextSnapshot(cached.userContextRaw);
          snapshot.userContextText = buildUserContextText(cached.userContextRaw, { query, subjectTitle });
        }
        return snapshot;
      }

      const [factsResult, preferencesResult, summariesResult] = await Promise.all([
        client
          .from("sism_memory_facts")
          .select("id,user_id,key,value,source,consent_at,confirmed_at,created_at,expires_at")
          .eq("user_id", userId)
          .order("created_at", { ascending: true })
          .limit(50),
        client
          .from("sism_memory_preferences")
          .select("preferences")
          .eq("user_id", userId)
          .maybeSingle(),
        client
          .from("sism_conversation_summaries")
          .select("conversation_id,summary,updated_at")
          .eq("user_id", userId)
          .order("updated_at", { ascending: false })
          .limit(3),
      ]);

      // Fault isolation: a missing/unavailable memory table must never disable
      // the rest of user context (profile/subjects/activity still assemble).
      const memoryTableDegraded = Boolean(factsResult.error || preferencesResult.error || summariesResult.error);
      if (memoryTableDegraded) {
        console.warn(
          "[sism] memory recall degraded (continuing with available sources):",
          factsResult.error?.message ||
            preferencesResult.error?.message ||
            summariesResult.error?.message
        );
      }

      const now = Date.now();
      const facts = ((factsResult.data ?? []) as MemoryRow[])
        .map(rowToFact)
        .filter((fact) => !fact.expiresAt || Date.parse(fact.expiresAt) > now);
      const selected = relevantFacts(facts, query).slice(0, maxItems);
      const preferences = ((preferencesResult.data as PreferenceRow | null)?.preferences ?? {}) as Record<
        string,
        string | number | boolean
      >;
      const summaries = ((summariesResult.data ?? []) as SummaryRow[]).map((row) => ({
        conversationId: row.conversation_id,
        summary: row.summary,
        updatedAt: row.updated_at,
      }));

      // Server-side consent is authoritative: a stored `false` wins over any
      // client flag, and suppresses both server USER MEMORY and personal facts.
      const consentDenied = preferences.allowDataPersonalization === false;
      const effectiveIncludeUserContext = includeUserContext && !consentDenied;

      const snapshot: SISMMemorySnapshot = {
        preferences,
        summaries,
        consentedFacts: consentDenied ? [] : selected,
        degraded: memoryTableDegraded || facts.length === 0 ? "memory_unavailable" : undefined,
      };

      let cachedUserContextRaw: UserContextRaw | undefined;
      if (effectiveIncludeUserContext && conversationId) {
        try {
          const raw = await recallUserContext(client, userId, conversationId, {
            query,
            subjectId,
            subjectTitle,
          });
          const preparingFor = preferences.preparingFor || preferences.goal;
          const dailyGoal = preferences.dailyGoal;
          const onboardingGoal = preferences.onboardingGoal || preparingFor;
          const onboardingSubjects = preferences.onboardingSubjects;
          const onboardingLevel = preferences.onboardingLevel;
          if (
            (typeof onboardingGoal === "string" && onboardingGoal) ||
            (typeof dailyGoal === "string" && dailyGoal) ||
            (typeof onboardingSubjects === "string" && onboardingSubjects) ||
            (typeof onboardingLevel === "string" && onboardingLevel)
          ) {
            raw.goals = {
              preparingFor: typeof onboardingGoal === "string" ? onboardingGoal : undefined,
              dailyGoal: typeof dailyGoal === "string" ? dailyGoal : undefined,
              subjects: typeof onboardingSubjects === "string" ? onboardingSubjects : undefined,
              level: typeof onboardingLevel === "string" ? onboardingLevel : undefined,
            };
          }
          cachedUserContextRaw = raw;
          snapshot.userContext = buildUserContextSnapshot(raw);
          snapshot.userContextText = buildUserContextText(raw, { query, subjectTitle });
        } catch (error) {
          console.warn("[sism] user context recall failed:", error instanceof Error ? error.message : error);
        }
      }

      if (canUseCache) {
        if (userMemoryCache.size >= MEMORY_CACHE_MAX) {
          const oldest = userMemoryCache.keys().next().value;
          if (oldest !== undefined) userMemoryCache.delete(oldest);
        }
        userMemoryCache.set(cacheKey, {
          facts,
          preferences,
          summaries,
          memoryTableDegraded,
          userContextRaw: cachedUserContextRaw,
          expiresAt: Date.now() + MEMORY_CACHE_TTL_MS,
        });
      }

      return snapshot;
    },

    async remember({ userId, fact }): Promise<SISMConsentedFact> {
      const full: SISMConsentedFact = {
        ...fact,
        id: newId(),
        userId,
        createdAt: new Date().toISOString(),
      };
      if (!client) throw new Error("Memory persistence is unavailable without an authenticated session.");

      const { error } = await client.from("sism_memory_facts").insert({
        id: full.id,
        user_id: userId,
        key: full.key,
        value: full.value,
        source: full.source,
        consent_at: full.consentAt,
        confirmed_at: full.confirmedAt ?? null,
        created_at: full.createdAt,
        expires_at: full.expiresAt ?? null,
      });
      if (error) throw new Error(`Could not persist memory fact: ${error.message}`);
      invalidateUserMemoryCache(userId);
      return full;
    },

    async forget({ userId, factId }): Promise<void> {
      if (!client) throw new Error("Memory persistence is unavailable without an authenticated session.");
      const { error } = await client
        .from("sism_memory_facts")
        .delete()
        .eq("user_id", userId)
        .eq("id", factId);
      if (error) throw new Error(`Could not delete memory fact: ${error.message}`);
      invalidateUserMemoryCache(userId);
    },
  };
}

/**
 * Persist a lightweight conversation summary so later turns can retrieve
 * prior discussion topics. Called by the tutor route after each turn
 * completes. Fire-and-forget: failures only warn, never break the turn.
 */
export async function saveConversationSummary(
  client: SupabaseClient,
  userId: string,
  conversationId: string,
  summary: string
): Promise<void> {
  if (!userId || !conversationId || !summary.trim()) return;
  try {
    const { error } = await client
      .from("sism_conversation_summaries")
      .upsert(
        {
          user_id: userId,
          conversation_id: conversationId,
          summary: summary.trim(),
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id,conversation_id" }
      );
    if (error) console.warn("[sism] could not save conversation summary:", error.message);
    else invalidateUserMemoryCache(userId);
  } catch {
    /* summary persistence unavailable — turn continues unaffected */
  }
}
