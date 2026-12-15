import test from "node:test";
import assert from "node:assert/strict";
import {
  buildUserContextSnapshot,
  buildUserContextText,
} from "../src/lib/sism/memory.ts";

test("buildUserContextText returns empty string for empty context", () => {
  const text = buildUserContextText({
    subjects: [],
    recentDocuments: [],
    recentNotes: [],
    recentConversations: [],
  });
  assert.equal(text, "");
});

test("buildUserContextText includes profile name", () => {
  const text = buildUserContextText({
    profile: { name: "Ada" },
    subjects: [],
    recentDocuments: [],
    recentNotes: [],
    recentConversations: [],
  });
  assert.match(text, /Student name: Ada/);
});

test("buildUserContextText includes subjects with codes", () => {
  const text = buildUserContextText({
    profile: undefined,
    subjects: [{ title: "Operating Systems", code: "CS301" }, { title: "Math" }],
    recentDocuments: [],
    recentNotes: [],
    recentConversations: [],
  });
  assert.match(text, /Operating Systems \(CS301\)/);
  assert.match(text, /Math/);
});

test("buildUserContextText includes recent documents and notes", () => {
  const text = buildUserContextText({
    subjects: [],
    recentDocuments: [
      { filename: "syllabus.pdf", subjectTitle: "Operating Systems" },
      { filename: "notes.txt", subjectTitle: "Math" },
    ],
    recentNotes: [{ title: "Lecture 1", type: "summary" }],
    recentConversations: [],
  });
  assert.match(text, /syllabus.pdf \[Operating Systems\]/);
  assert.match(text, /notes.txt \[Math\]/);
  assert.match(text, /Lecture 1 \[summary\]/);
});

test("buildUserContextText includes study activity", () => {
  const text = buildUserContextText({
    subjects: [],
    recentDocuments: [],
    recentNotes: [],
    recentConversations: [],
    studyActivity: { activeMinutes30d: 125, sessions30d: 8, topSubject: "Operating Systems" },
  });
  assert.match(text, /125 active minutes/);
  assert.match(text, /8 sessions/);
  assert.match(text, /Operating Systems/);
});

test("buildUserContextText includes assessments", () => {
  const text = buildUserContextText({
    subjects: [],
    recentDocuments: [],
    recentNotes: [],
    recentConversations: [],
    assessments: {
      averageScore: 82.5,
      strengths: ["Processes", "Memory Management"],
      weaknesses: ["Concurrency", "Deadlocks"],
    },
  });
  assert.match(text, /Average quiz score: 83%/);
  assert.match(text, /Strong topics: Processes/);
  assert.match(text, /Weak topics: Concurrency/);
});

test("buildUserContextText includes recent conversations", () => {
  const text = buildUserContextText({
    subjects: [],
    recentDocuments: [],
    recentNotes: [],
    recentConversations: [{ title: "OS basics", updatedAt: "2026-12-10T10:00:00Z" }],
  });
  assert.match(text, /OS basics \(2026-12-10\)/);
});

test("buildUserContextText is capped at 1,500 characters", () => {
  const longSubject = "x".repeat(200);
  const text = buildUserContextText({
    subjects: Array(30).fill({ title: longSubject, code: "" }),
    recentDocuments: [],
    recentNotes: [],
    recentConversations: [],
  });
  assert.ok(text.length <= 1_500, `expected <= 1500, got ${text.length}`);
});

test("buildUserContextSnapshot preserves structure", () => {
  const raw = {
    profile: { name: "Ada" },
    goals: { preparingFor: "JEE", dailyGoal: "Revise optics" },
    subjects: [{ title: "OS", code: "CS301" }],
    recentDocuments: [],
    recentNotes: [],
    studyActivity: { activeMinutes30d: 10, sessions30d: 2 },
    assessments: { averageScore: 90, strengths: [], weaknesses: [] },
    recentTopics: ["photosynthesis", "mitosis"],
    recentConversations: [],
  };
  const snapshot = buildUserContextSnapshot(raw);
  assert.equal(snapshot.profile?.name, "Ada");
  assert.equal(snapshot.goals?.preparingFor, "JEE");
  assert.equal(snapshot.goals?.dailyGoal, "Revise optics");
  assert.equal(snapshot.subjects[0].title, "OS");
  assert.equal(snapshot.subjects[0].code, "CS301");
  assert.equal(snapshot.studyActivity?.activeMinutes30d, 10);
  assert.equal(snapshot.assessments?.averageScore, 90);
  assert.ok(snapshot.recentTopics?.includes("photosynthesis"));
});

test("buildUserContextText prioritizes relevant sections over inventory", () => {
  const text = buildUserContextText(
    {
      profile: { name: "Ada" },
      subjects: [{ title: "Quantum Physics", code: "QP101" }],
      recentDocuments: [
        { filename: "quantum_notes.pdf", subjectTitle: "Quantum Physics" },
        { filename: "history_essay.pdf", subjectTitle: "History" },
      ],
      recentNotes: [{ title: "Wave-particle duality", type: "summary" }],
      studyActivity: { activeMinutes30d: 60, sessions30d: 4, topSubject: "Quantum Physics" },
      assessments: { averageScore: 85, strengths: ["Quantum Physics"], weaknesses: ["Quantum entanglement"] },
      recentTopics: ["Quantum Physics"],
      recentConversations: [],
    },
    { query: "quantum physics wave particle", subjectTitle: "Quantum Physics" }
  );
  // Relevant sections should appear before general inventory.
  const relevantIndex = text.indexOf("Relevant documents");
  const generalIndex = text.indexOf("Recent documents");
  assert.ok(relevantIndex >= 0, "expected relevant documents section");
  assert.ok(generalIndex >= 0, "expected recent documents section");
  assert.ok(relevantIndex < generalIndex, "relevant documents should come before general inventory");
  // Weak topic relevant now should be surfaced.
  assert.ok(text.includes("Weak topics relevant now"), "expected weak topics relevant now");
});

test("buildUserContextText includes goals when present", () => {
  const text = buildUserContextText({
    profile: { name: "Ada" },
    goals: { preparingFor: "NEET 2026", dailyGoal: "Complete biology chapter" },
    subjects: [],
    recentDocuments: [],
    recentNotes: [],
    recentConversations: [],
  });
  assert.ok(text.includes("preparing for NEET 2026"), "expected preparingFor goal");
  assert.ok(text.includes("daily goal: Complete biology chapter"), "expected daily goal");
});

test("buildUserContextText caps at 1500 characters with many subjects", () => {
  const longSubject = "x".repeat(200);
  const text = buildUserContextText({
    profile: undefined,
    goals: undefined,
    subjects: Array(30).fill({ title: longSubject, code: "" }),
    recentDocuments: [],
    recentNotes: [],
    studyActivity: undefined,
    assessments: undefined,
    recentTopics: [],
    recentConversations: [],
  });
  assert.ok(text.length <= 1_500, `expected <= 1500, got ${text.length}`);
});
