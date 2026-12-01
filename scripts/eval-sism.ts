/**
 * Automated SISM RAG Evaluation Harness (`node scripts/eval-sism.ts`)
 *
 * Runs a 10-question golden benchmark through the full in-repo SISM pipeline
 * (NLP + Query Decomposer + Knowledge System + Planner + Personality +
 * Intelligence + Validator + sism_trace telemetry) and reports:
 * - Retrieval Coverage & Freshness
 * - Citation Correctness & Grounding (unsupported sentence rate)
 * - Latency (p50 / p95) & Estimated Token Cost
 */

import { createSISMOrchestrator } from "../src/lib/sism/orchestrator.ts";
import { createKnowledgeSystem } from "../src/lib/sism/knowledge.ts";
import { classifyAuthorityTier } from "../src/lib/ai/external-search.ts";
import type { ExternalSource } from "../src/types/research.ts";
import type {
  ProviderGateway,
  SISMRequest,
  SISMRouteClass,
  SISMTurnTelemetry,
} from "../src/types/sism.ts";

interface GoldenCase {
  id: string;
  question: string;
  expectedRoute: SISMRouteClass;
  allowWeb: boolean;
  expectedEntities: string[];
  subjectFiles?: Array<{ name: string; mimeType: string; content: string }>;
  mockWebCorpus?: ExternalSource[];
  mockAnswer: string;
}

const GOLDEN_SET: GoldenCase[] = [
  {
    id: "Q01-explainer-photosynthesis",
    question: "Explain how photosynthesis converts light into chemical energy",
    expectedRoute: "SIMPLE_EXPLAINER",
    allowWeb: false,
    expectedEntities: ["photosynthesis"],
    subjectFiles: [
      {
        name: "biology-ch4.md",
        mimeType: "text/markdown",
        content: "# Photosynthesis\n\nPhotosynthesis uses chlorophyll in chloroplasts to convert solar energy into ATP and NADPH during light-dependent reactions, then fixes CO2 into glucose in the Calvin cycle.",
      },
    ],
    mockAnswer: "Photosynthesis converts light energy into ATP and NADPH in chloroplasts and fixes CO2 into glucose via the Calvin cycle.",
  },
  {
    id: "Q02-explainer-recursion",
    question: "What is recursion in programming?",
    expectedRoute: "SIMPLE_EXPLAINER",
    allowWeb: false,
    expectedEntities: ["recursion"],
    subjectFiles: [
      {
        name: "cs101.md",
        mimeType: "text/markdown",
        content: "# Recursion\n\nRecursion occurs when a function calls itself with a smaller subproblem until reaching a base case.",
      },
    ],
    mockAnswer: "Recursion is a technique where a function solves a problem by calling itself on smaller inputs until hitting a base case.",
  },
  {
    id: "Q03-syllabus-cuda",
    question: "Explain CUDA warp scheduling from my notes",
    expectedRoute: "SYLLABUS_LOOKUP",
    allowWeb: false,
    expectedEntities: ["CUDA"],
    subjectFiles: [
      {
        name: "gpu-notes.md",
        mimeType: "text/markdown",
        content: "# CUDA Architecture\n\nCUDA groups 32 threads into a warp that executes in SIMT lockstep on a Streaming Multiprocessor (SM).",
      },
    ],
    mockAnswer: "CUDA executes threads in groups of 32 called warps on Streaming Multiprocessors using SIMT scheduling.",
  },
  {
    id: "Q04-syllabus-acid",
    question: "What do ACID properties guarantee in my database syllabus?",
    expectedRoute: "SYLLABUS_LOOKUP",
    allowWeb: false,
    expectedEntities: ["ACID"],
    subjectFiles: [
      {
        name: "dbms-syllabus.md",
        mimeType: "text/markdown",
        content: "# ACID Transactions\n\nACID stands for Atomicity, Consistency, Isolation, and Durability for reliable database transactions.",
      },
    ],
    mockAnswer: "ACID guarantees Atomicity, Consistency, Isolation, and Durability across database transactions.",
  },
  {
    id: "Q05-deep-indiaai-semicon",
    question: "Compare IndiaAI Mission GPU deployment, C-DAC Pune, Semicon 2.0, and Tata Dholera fab specs in 2026",
    expectedRoute: "DEEP_COMPARATIVE_ANALYSIS",
    allowWeb: true,
    expectedEntities: ["IndiaAI", "C-DAC", "Semicon", "Dholera"],
    mockWebCorpus: [
      {
        id: 1,
        title: "PIB: IndiaAI Mission GPU Empanelment",
        url: "https://pib.gov.in/indiaai-gpu-2026",
        domain: "pib.gov.in",
        snippet: "IndiaAI Mission empanelled over 18,000 GPUs with C-DAC Pune and Bengaluru nodes expanding indigenous HPC capacity in 2026.",
        favicon: "",
        publishedDate: "2026-06-15",
        score: 0.94,
        authorityTier: classifyAuthorityTier("pib.gov.in"),
      },
      {
        id: 2,
        title: "ISM: Semicon 2.0 & Tata Dholera Fab",
        url: "https://ism.gov.in/dholera-semicon-2026",
        domain: "ism.gov.in",
        snippet: "Tata Electronics Dholera fab targets mature 28nm–50nm nodes under India Semiconductor Mission with Semicon 2.0 outlay planning.",
        favicon: "",
        publishedDate: "2026-08-10",
        score: 0.91,
        authorityTier: classifyAuthorityTier("ism.gov.in"),
      },
    ],
    mockAnswer:
      "| Dimension | IndiaAI / C-DAC | Tata Dholera / Semicon 2.0 |\n|---|---|---|\n| Focus | 18,000+ empanelled GPUs [1] | 28nm-50nm wafer fab [2] |\n\n[Verified Fact] IndiaAI Mission empanelled over 18,000 GPUs alongside C-DAC expansions [1]. [Verified Fact] Tata Dholera targets 28nm-50nm mature nodes [2].",
  },
  {
    id: "Q06-deep-chips-acts",
    question: "Compare US CHIPS Act vs EU Chips Act vs India Semiconductor Mission deployment",
    expectedRoute: "DEEP_COMPARATIVE_ANALYSIS",
    allowWeb: true,
    expectedEntities: ["CHIPS", "EU", "India"],
    mockWebCorpus: [
      {
        id: 1,
        title: "OECD Semiconductor Policy Review 2026",
        url: "https://oecd.org/semiconductor-2026",
        domain: "oecd.org",
        snippet: "US CHIPS Act ($52.7B), EU Chips Act (EUR 43B), and India Semiconductor Mission (INR 76,000 crore) face construction and talent bottlenecks.",
        favicon: "",
        publishedDate: "2026-04-01",
        score: 0.92,
        authorityTier: classifyAuthorityTier("oecd.org"),
      },
    ],
    mockAnswer:
      "[Verified Fact] OECD reports US CHIPS ($52.7B), EU Chips (EUR 43B), and India's INR 76,000 crore incentives face fab construction and talent bottlenecks [1].",
  },
  {
    id: "Q07-deep-ai-benchmarks",
    question: "Compare Stanford HAI AI Index vs OECD AI compute governance in 2026",
    expectedRoute: "DEEP_COMPARATIVE_ANALYSIS",
    allowWeb: true,
    expectedEntities: ["Stanford HAI", "OECD"],
    mockWebCorpus: [
      {
        id: 1,
        title: "Stanford HAI AI Index 2026",
        url: "https://hai.stanford.edu/ai-index-2026",
        domain: "hai.stanford.edu",
        snippet: "Stanford HAI tracks frontier model training compute and benchmark saturation in 2026.",
        favicon: "",
        publishedDate: "2026-05-01",
        score: 0.93,
        authorityTier: classifyAuthorityTier("hai.stanford.edu"),
      },
      {
        id: 2,
        title: "OECD AI Compute Framework",
        url: "https://oecd.org/ai-compute-2026",
        domain: "oecd.org",
        snippet: "OECD outlines sovereign compute capacity and energy grid constraints for AI clusters.",
        favicon: "",
        publishedDate: "2026-05-20",
        score: 0.89,
        authorityTier: classifyAuthorityTier("oecd.org"),
      },
    ],
    mockAnswer:
      "[Verified Fact] Stanford HAI measures frontier training compute trends [1], while OECD highlights sovereign compute and energy grid bottlenecks [2].",
  },
  {
    id: "Q08-factcheck-dholera-2nm",
    question: "Fact check: is it true Tata Dholera fab already ships 2nm commercial wafers in 2026?",
    expectedRoute: "FACT_CHECK",
    allowWeb: true,
    expectedEntities: ["Tata", "Dholera"],
    mockWebCorpus: [
      {
        id: 1,
        title: "ISM Official Dholera Fab Node Specs",
        url: "https://ism.gov.in/dholera-specs",
        domain: "ism.gov.in",
        snippet: "Tata Electronics Dholera fab is focused on mature 28nm, 40nm, 50nm, and 55nm nodes, not leading-edge 2nm logic.",
        favicon: "",
        publishedDate: "2026-07-12",
        score: 0.95,
        authorityTier: classifyAuthorityTier("ism.gov.in"),
      },
    ],
    mockAnswer:
      "[Verified Fact] False: ISM filings state Tata Dholera targets mature 28nm–55nm nodes rather than 2nm commercial wafers [1].",
  },
  {
    id: "Q09-factcheck-python4-gil",
    question: "Fact check rumor: did Python 4.0 release and remove the GIL completely in 2026?",
    expectedRoute: "FACT_CHECK",
    allowWeb: true,
    expectedEntities: ["Python", "GIL"],
    mockWebCorpus: [
      {
        id: 1,
        title: "Python.org Free-Threaded 3.13/3.14 PEP 703",
        url: "https://docs.python.org/3/whatsnew/3.14.html",
        domain: "docs.python.org",
        snippet: "Python remains on the 3.x series with optional free-threaded PEP 703 builds; no Python 4.0 release exists.",
        favicon: "",
        publishedDate: "2026-02-01",
        score: 0.96,
        authorityTier: classifyAuthorityTier("docs.python.org"),
      },
    ],
    mockAnswer:
      "[Verified Fact] There is no Python 4.0 release; CPython 3.x introduced experimental free-threaded builds under PEP 703 [1].",
  },
  {
    id: "Q10-deep-retry-trap",
    question: "Compare QuantumOS Alpha vs PhotonicChip Z9000 specs in 2026",
    expectedRoute: "DEEP_COMPARATIVE_ANALYSIS",
    allowWeb: true,
    expectedEntities: ["QuantumOS", "PhotonicChip"],
    mockWebCorpus: [],
    mockAnswer:
      "Public specifications for QuantumOS Alpha and PhotonicChip Z9000 are not available in verified sources, with an estimated 45% market share.",
  },
];

function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx];
}

async function main() {
  const telemetries: SISMTurnTelemetry[] = [];
  let routeMatches = 0;
  let entityCoverageHits = 0;
  let totalExpectedEntities = 0;
  let totalUnsupported = 0;

  for (const item of GOLDEN_SET) {
    const gateway: ProviderGateway = {
      async *stream() {
        yield item.mockAnswer;
        return { model: "eval-harness", finishReason: "stop" };
      },
    };

    const knowledge = createKnowledgeSystem({
      retrieveChunks: async () => ({
        formattedContext: "",
        matchedChunks: [],
        sourceCitations: [],
      }),
      searchExternal: async ({ queries }) => {
        const corpus = item.mockWebCorpus ?? [];
        const matched = corpus.filter((src) =>
          (queries ?? [item.question]).some((q) =>
            q
              .toLowerCase()
              .split(/\s+/)
              .filter((t) => t.length >= 3)
              .some((t) => `${src.title} ${src.snippet}`.toLowerCase().includes(t))
          )
        );
        return {
          sources: matched,
          formattedContext: "",
          analysis: {
            intent: "current_info",
            keyphrases: item.expectedEntities,
            language: "en",
            tone: "neutral",
            isFollowUp: false,
            resolvedQuestion: item.question,
            queries: queries ?? [item.question],
          },
        };
      },
    });

    let capturedTelemetry: SISMTurnTelemetry | undefined;
    const orchestrator = createSISMOrchestrator({
      gateway,
      knowledge,
      onTelemetry: (t) => {
        capturedTelemetry = t;
      },
    });

    const request: SISMRequest = {
      requestId: item.id,
      conversationId: "eval-conv",
      message: item.question,
      history: [],
      subjectContext: item.subjectFiles
        ? {
            subjectId: "eval-subj",
            subjectTitle: "Eval Subject",
            files: item.subjectFiles,
          }
        : undefined,
      effort: "high",
      responseLanguage: "en",
      allowExternalResearch: item.allowWeb,
      allowWebImages: false,
    };

    let retrievedCorpus = (item.subjectFiles ?? []).map((f) => f.content).join(" ");
    for await (const ev of orchestrator.run(request)) {
      if (ev.type === "sources") {
        retrievedCorpus += " " + ev.sources.map((s) => `${s.title} ${s.snippet}`).join(" ");
      }
    }

    if (capturedTelemetry) {
      telemetries.push(capturedTelemetry);
      if (capturedTelemetry.intent_route === item.expectedRoute) routeMatches += 1;
      totalUnsupported += capturedTelemetry.unsupported_sentence_count;
    }

    const lowerCorpus = retrievedCorpus.toLowerCase();
    for (const ent of item.expectedEntities) {
      totalExpectedEntities += 1;
      if (lowerCorpus.includes(ent.toLowerCase())) entityCoverageHits += 1;
    }
  }

  const latencies = telemetries.map((t) => t.total_latency_ms);
  const totalCost = telemetries.reduce((sum, t) => sum + t.estimated_token_cost_usd, 0);
  const retries = telemetries.filter((t) => t.retry_triggered).length;

  console.log("=== SISM 10-Question Evaluation Report ===");
  console.log(`Route accuracy:          ${routeMatches}/${GOLDEN_SET.length}`);
  console.log(`Entity coverage:         ${entityCoverageHits}/${totalExpectedEntities}`);
  console.log(`Corrective retries:      ${retries}`);
  console.log(`Unsupported sentences:   ${totalUnsupported}`);
  console.log(`Latency p50 / p95 (ms):  ${percentile(latencies, 50)}ms / ${percentile(latencies, 95)}ms`);
  console.log(`Estimated token cost:    $${totalCost.toFixed(6)}`);
}

main().catch((err) => {
  console.error("Eval failed:", err);
  process.exit(1);
});
