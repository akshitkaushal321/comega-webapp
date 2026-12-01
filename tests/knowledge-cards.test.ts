import test from "node:test";
import assert from "node:assert/strict";
import {
  analyzeQuestionAndResponse,
  generateKnowledgeCards,
  scoreAndSelectKnowledgeCards,
  scoreKnowledgeCardCandidate,
  type KnowledgeCardCandidate,
  type KnowledgeCardInput,
} from "../src/lib/ai/knowledge-cards.ts";

test("extracts covered concepts, entities, and headings from question and response", () => {
  const analysis = analyzeQuestionAndResponse({
    question: "What is NVIDIA?",
    answer: [
      "## Overview",
      "NVIDIA is a technology company founded in 1993 by Jensen Huang, Chris Malachowsky, and Curtis Priem.",
      "## GPUs and Graphics",
      "NVIDIA designs GPUs (Graphics Processing Units) originally built for 3D gaming and rendering.",
      "## CUDA Platform",
      "CUDA is NVIDIA's parallel computing platform that lets developers run general-purpose workloads on GPUs.",
    ].join("\n"),
    subjectTitle: "Computer Science",
  });

  assert.equal(analysis.anchorSubject, "NVIDIA");
  assert.ok(analysis.coveredHeadings.some((h) => /CUDA/i.test(h)));
  assert.ok(analysis.coveredHeadings.some((h) => /GPUs/i.test(h)));
  assert.ok(analysis.entities.includes("NVIDIA"));
  assert.ok(analysis.entities.includes("CUDA"));
  assert.ok(analysis.coveredConcepts.includes("cuda"));
  assert.ok(analysis.coveredConcepts.includes("gpus"));
});

test("NVIDIA example: selects GPU manufacturing, AMD competition, and AI ecosystem while rejecting repeated and generic cards", async () => {
  const input: KnowledgeCardInput = {
    question: "What is NVIDIA?",
    answer: [
      "## Company History",
      "NVIDIA was founded in 1993 and grew from PC graphics cards into a major computing company.",
      "## GPUs",
      "NVIDIA's GPUs power gaming, visualization, and accelerated computing.",
      "## CUDA",
      "CUDA is NVIDIA's parallel computing software layer used by developers.",
    ].join("\n"),
    subjectTitle: "Technology",
  };

  const candidates: KnowledgeCardCandidate[] = [
    // Repeated concepts (already covered in headings/body)
    {
      title: "CUDA parallel computing",
      description: "Learn how CUDA works on NVIDIA GPUs.",
      query: "How does CUDA parallel computing work on NVIDIA GPUs?",
      connection: "Extends the CUDA section.",
      concepts: ["cuda", "parallel", "computing"],
    },
    // Generic template (must be rejected)
    {
      title: "Real-world applications of NVIDIA",
      description: "See where NVIDIA is used in practice.",
      query: "What are the real-world applications of NVIDIA?",
      connection: "General applications.",
    },
    // Unrelated topic (must be rejected)
    {
      title: "Photosynthesis in chloroplasts",
      description: "How plants convert sunlight into glucose.",
      query: "How does photosynthesis work in chloroplasts?",
      connection: "Biological energy conversion.",
    },
    // Three genuinely unexplored, high-value extensions
    {
      title: "GPU manufacturing and TSMC",
      description: "Explore how NVIDIA designs chips as a fabless company relying on foundries like TSMC.",
      query: "How does NVIDIA manufacture its GPUs through foundries like TSMC?",
      connection: "Extends NVIDIA's GPU hardware overview into semiconductor fabrication.",
      concepts: ["manufacturing", "tsmc", "foundry", "semiconductor"],
    },
    {
      title: "AMD competition in GPUs",
      description: "Compare NVIDIA's GPU architecture and ROCm vs CUDA against rival AMD.",
      query: "How does NVIDIA compete with AMD in gaming and data-center GPUs?",
      connection: "Places NVIDIA's GPUs and CUDA in competitive market context.",
      concepts: ["amd", "competition", "rocm"],
    },
    {
      title: "NVIDIA's AI ecosystem",
      description: "Discover TensorRT, cuDNN, and DGX systems powering modern AI training.",
      query: "What makes up NVIDIA's AI ecosystem beyond basic GPUs and CUDA?",
      connection: "Connects NVIDIA's GPU and CUDA foundation to full-stack AI infrastructure.",
      concepts: ["ecosystem", "tensorrt", "cudnn", "dgx"],
    },
  ];

  const result = await generateKnowledgeCards(input, {
    generateCandidates: () => candidates,
  });

  assert.equal(result.length, 3);
  const titles = result.map((c) => c.title);
  assert.ok(titles.includes("GPU manufacturing and TSMC"));
  assert.ok(titles.includes("AMD competition in GPUs"));
  assert.ok(titles.includes("NVIDIA's AI ecosystem"));
  assert.ok(!titles.some((t) => /CUDA parallel/i.test(t)));
  assert.ok(!titles.some((t) => /Real-world applications/i.test(t)));
  assert.ok(!titles.some((t) => /Photosynthesis/i.test(t)));
  for (const card of result) {
    assert.match(card.query, /NVIDIA/i);
    assert.ok(card.query.endsWith("?"));
  }
});

test("Photosynthesis example: selects limiting factors, ecological importance, and experiments while rejecting keyword-only matches", async () => {
  const input: KnowledgeCardInput = {
    question: "What is photosynthesis?",
    answer:
      "Photosynthesis is the process by which green plants convert sunlight, water, and carbon dioxide into glucose and oxygen inside chloroplasts.",
    subjectTitle: "Biology",
  };

  const candidates: KnowledgeCardCandidate[] = [
    // Keyword-only trap: matches "light" from sunlight, but unrelated physics topic
    {
      title: "Speed of light in vacuum",
      description: "Explore why light travels at 299,792 km/s in a vacuum.",
      query: "Why is the speed of light constant in a vacuum?",
      connection: "Relates to light waves.",
      concepts: ["speed", "vacuum", "relativity"],
    },
    // Repeated basic process
    {
      title: "Glucose and oxygen process",
      description: "Review how plants make glucose and oxygen from water and carbon dioxide.",
      query: "How do plants make glucose and oxygen during photosynthesis?",
      connection: "Repeats basic process.",
      concepts: ["glucose", "oxygen", "water"],
    },
    {
      title: "Limiting factors of photosynthesis",
      description: "Understand how light intensity, CO2 concentration, and temperature cap the reaction rate.",
      query: "What are the limiting factors that affect the rate of photosynthesis?",
      connection: "Deepens the basic photosynthesis process by examining rate-limiting variables.",
      concepts: ["limiting", "factors", "intensity", "temperature"],
    },
    {
      title: "Ecological importance of photosynthesis",
      description: "See how photosynthesis anchors global food webs and regulates atmospheric oxygen.",
      query: "Why is photosynthesis ecologically important for global ecosystems and food webs?",
      connection: "Connects cellular photosynthesis to planetary ecology.",
      concepts: ["ecological", "importance", "ecosystems", "food"],
    },
    {
      title: "Classic photosynthesis experiments",
      description: "Examine Priestley's bell jar and starch tests that proved how photosynthesis works.",
      query: "What classic experiments demonstrated how photosynthesis works?",
      connection: "Shows the experimental evidence behind the photosynthesis process.",
      concepts: ["experiments", "priestley", "starch"],
    },
  ];

  const result = await generateKnowledgeCards(input, {
    generateCandidates: () => candidates,
  });

  assert.equal(result.length, 3);
  const titles = result.map((c) => c.title);
  assert.ok(titles.includes("Limiting factors of photosynthesis"));
  assert.ok(titles.includes("Ecological importance of photosynthesis"));
  assert.ok(titles.includes("Classic photosynthesis experiments"));
  assert.ok(!titles.some((t) => /Speed of light/i.test(t)));
  assert.ok(!titles.some((t) => /Glucose and oxygen/i.test(t)));
});

test("Democracy example: selects institutions, electoral systems, and challenges while rejecting keyword-only matches", async () => {
  const input: KnowledgeCardInput = {
    question: "What is democracy?",
    answer:
      "Democracy is a system of government where power rests with the people. Its core principles include political equality, free speech, and majority rule with minority rights.",
    subjectTitle: "Political Science",
  };

  const candidates: KnowledgeCardCandidate[] = [
    // Keyword-only match on "system"
    {
      title: "Operating systems scheduling",
      description: "How OS kernels schedule CPU processes.",
      query: "How do operating systems schedule processes?",
      connection: "Another type of system.",
      concepts: ["operating", "kernel", "cpu"],
    },
    {
      title: "Democratic institutions",
      description: "Examine how legislatures, independent courts, and constitutions uphold democracy.",
      query: "What key democratic institutions keep power balanced in a democracy?",
      connection: "Shows how democracy's principles are operationalized through institutions.",
      concepts: ["institutions", "legislature", "courts", "constitution"],
    },
    {
      title: "Electoral systems comparison",
      description: "Compare first-past-the-post and proportional representation in democracies.",
      query: "How do different electoral systems work in a democracy?",
      connection: "Extends democracy's voting principle into concrete voting mechanics.",
      concepts: ["electoral", "proportional", "representation"],
    },
    {
      title: "Modern challenges to democracy",
      description: "Analyze polarization, misinformation, and democratic backsliding.",
      query: "What are the major challenges facing modern democracies today?",
      connection: "Explores real pressures testing democratic principles.",
      concepts: ["challenges", "polarization", "backsliding"],
    },
  ];

  const result = await generateKnowledgeCards(input, {
    generateCandidates: () => candidates,
  });

  assert.equal(result.length, 3);
  assert.deepEqual(
    result.map((c) => c.title),
    [
      "Democratic institutions",
      "Electoral systems comparison",
      "Modern challenges to democracy",
    ]
  );
});

test("preserves original subject across follow-up questions using conversation context", async () => {
  const input: KnowledgeCardInput = {
    question: "How does it handle parallel computing?",
    answer:
      "It uses thousands of smaller cores organized into streaming multiprocessors to execute many threads simultaneously.",
    subjectTitle: "Computer Science",
    history: [
      { role: "user", content: "What is NVIDIA?" },
      {
        role: "assistant",
        content:
          "NVIDIA is a technology company known for GPUs, CUDA parallel computing, and AI hardware.",
      },
    ],
  };

  const analysis = analyzeQuestionAndResponse(input);
  assert.equal(analysis.isFollowUp, true);
  assert.equal(analysis.anchorSubject, "NVIDIA");

  const result = await generateKnowledgeCards(input, {
    generateCandidates: (_in, ctx) => [
      {
        title: `${ctx.anchorSubject} Tensor Cores`,
        description: `Learn how ${ctx.anchorSubject} Tensor Cores accelerate matrix math beyond standard cores.`,
        query: `How do ${ctx.anchorSubject}'s Tensor Cores differ from standard CUDA cores?`,
        connection: `Builds on ${ctx.anchorSubject}'s parallel multiprocessor explanation.`,
        concepts: ["tensor", "cores", "matrix"],
      },
      {
        title: `${ctx.anchorSubject} NVLink interconnect`,
        description: `See how ${ctx.anchorSubject} connects multiple GPUs for large-scale parallel workloads.`,
        query: `How does ${ctx.anchorSubject} NVLink scale parallel computing across multiple GPUs?`,
        connection: `Extends single-GPU parallelism in ${ctx.anchorSubject} to multi-GPU clusters.`,
        concepts: ["nvlink", "interconnect", "cluster"],
      },
    ],
  });

  assert.equal(result.length, 2);
  assert.ok(result.every((card) => /NVIDIA/i.test(card.query)));
});

test("topic change drops unrelated prior conversation history", () => {
  const analysis = analyzeQuestionAndResponse({
    question: "What is democracy?",
    answer: "Democracy is a form of government where citizens exercise power through voting.",
    history: [
      { role: "user", content: "What is photosynthesis?" },
      { role: "assistant", content: "Photosynthesis converts sunlight into chemical energy." },
    ],
  });

  assert.equal(analysis.isFollowUp, false);
  assert.equal(analysis.anchorSubject, "democracy");
  assert.equal(analysis.relevantHistory.length, 0);
});

test("returns fewer than 3 cards rather than padding with unrelated or generic cards", async () => {
  const input: KnowledgeCardInput = {
    question: "What is CRISPR?",
    answer: "CRISPR is a gene-editing tool adapted from bacterial immune systems using Cas9.",
    subjectTitle: "Biology",
  };

  const result = await generateKnowledgeCards(input, {
    generateCandidates: () => [
      {
        title: "Prime editing vs CRISPR-Cas9",
        description: "Compare newer prime editing techniques with standard Cas9 cuts.",
        query: "How does prime editing improve on standard CRISPR-Cas9?",
        connection: "Extends CRISPR-Cas9 gene editing.",
        concepts: ["prime", "editing"],
      },
      // Generic template -> rejected
      {
        title: "Common misconceptions about CRISPR",
        description: "Frequent myths about CRISPR.",
        query: "What are the common misconceptions about CRISPR?",
      },
      // Unrelated -> rejected
      {
        title: "Roman aqueduct engineering",
        description: "How Rome transported water.",
        query: "How did Roman aqueducts work?",
      },
    ],
  });

  assert.equal(result.length, 1);
  assert.equal(result[0].title, "Prime editing vs CRISPR-Cas9");
});

test("deduplicates overlapping candidate sub-topics", () => {
  const input: KnowledgeCardInput = {
    question: "What is quantum entanglement?",
    answer: "Quantum entanglement links two particles so their states remain correlated across distance.",
  };
  const analysis = analyzeQuestionAndResponse(input);
  const selected = scoreAndSelectKnowledgeCards(
    [
      {
        title: "Bell's theorem experiments",
        description: "How Bell tests ruled out local hidden variables in quantum entanglement.",
        query: "How do Bell's theorem experiments prove quantum entanglement?",
        connection: "Tests entanglement correlations.",
        concepts: ["bell", "theorem", "experiments"],
      },
      {
        title: "Bell theorem test",
        description: "Another phrasing of Bell's theorem experiments for quantum entanglement.",
        query: "What is a Bell theorem test in quantum entanglement?",
        connection: "Tests entanglement.",
        concepts: ["bell", "theorem", "test"],
      },
    ],
    analysis,
    input
  );

  assert.equal(selected.length, 1);
});

test("scorer assigns explicit rejection reasons for generic, repeated, and unrelated candidates", () => {
  const input: KnowledgeCardInput = {
    question: "What is photosynthesis?",
    answer: "## Light Reactions\nChlorophyll absorbs sunlight to split water and produce ATP.",
  };
  const analysis = analyzeQuestionAndResponse(input);

  const generic = scoreKnowledgeCardCandidate(
    {
      title: "Ethical questions around photosynthesis",
      description: "Debates around photosynthesis.",
      query: "What ethical issues surround photosynthesis?",
    },
    analysis,
    input
  );
  assert.equal(generic.rejectedReason, "generic_template");

  const repeatedHeading = scoreKnowledgeCardCandidate(
    {
      title: "Light reactions in chlorophyll",
      description: "How chlorophyll absorbs light.",
      query: "How do light reactions work in photosynthesis?",
    },
    analysis,
    input
  );
  assert.equal(repeatedHeading.rejectedReason, "repeated_heading_concept");

  const unrelated = scoreKnowledgeCardCandidate(
    {
      title: "French Revolution taxation",
      description: "Taxation in 18th century France.",
      query: "How did taxation cause the French Revolution?",
    },
    analysis,
    input
  );
  assert.equal(unrelated.rejectedReason, "unrelated_topic");
});

test("offline fallback never emits generic template cards", async () => {
  const prevGroq = process.env.GROQ_API_KEY;
  const prevGemini = process.env.GEMINI_API_KEY;
  delete process.env.GROQ_API_KEY;
  delete process.env.GEMINI_API_KEY;

  try {
    const result = await generateKnowledgeCards({
      question: "What is photosynthesis?",
      answer:
        "Photosynthesis converts sunlight, water, and carbon dioxide into glucose and oxygen.",
      subjectTitle: "Biology",
    });

    assert.ok(result.length <= 3);
    for (const card of result) {
      assert.doesNotMatch(
        card.title,
        /Real-world applications|Key people and organi|Limitations and challenges|Common misconceptions|Ethical questions|Recent research/i
      );
    }
  } finally {
    if (prevGroq !== undefined) process.env.GROQ_API_KEY = prevGroq;
    if (prevGemini !== undefined) process.env.GEMINI_API_KEY = prevGemini;
  }
});
