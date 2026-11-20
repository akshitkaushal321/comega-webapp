import type { QuizDifficulty, QuizQuestion, AssessmentMode } from "@/types/assessment";

interface QuestionTemplate {
  topic: string;
  prompt: string;
  choices: string[];
  answerKey: number;
  rationale: string;
  difficulty: QuizDifficulty;
  sourcePageLocator?: string;
  questionType?: "mcq" | "explain_it_back";
  keyPoints?: string[];
}

export const QUESTION_BANK: Record<string, QuestionTemplate[]> = {
  general: [
    {
      topic: "Critical Thinking",
      prompt: "When analyzing an argument, what is the primary role of a counterexample?",
      choices: [
        "To strengthen the original claim",
        "To demonstrate that a universal claim is false",
        "To summarize the evidence presented",
        "To distract from the main hypothesis"
      ],
      answerKey: 1,
      rationale: "A single counterexample is sufficient to invalidate a universal or categorical assertion by showing a scenario where the premise holds but the conclusion does not.",
      difficulty: "easy",
      sourcePageLocator: "Logic & Critical Reasoning, Page 12",
    },
    {
      topic: "Scientific Method",
      prompt: "Why must a scientific hypothesis be falsifiable?",
      choices: [
        "To prove it is immediately true",
        "So it can be evaluated by empirical observation and potentially refuted",
        "To ensure everyone agrees with the findings",
        "To avoid needing any control experiments"
      ],
      answerKey: 1,
      rationale: "Falsifiability ensures that empirical evidence could contradict the hypothesis if it were incorrect, which is the foundational standard of scientific inquiry.",
      difficulty: "medium",
      sourcePageLocator: "Research Methodology, Page 4",
    },
    {
      topic: "Data Interpretation",
      prompt: "What does correlation between two variables fundamentally fail to establish?",
      choices: [
        "A mathematical relationship",
        "A direction of causal mechanism",
        "Statistical significance",
        "A trend line on a scatter plot"
      ],
      answerKey: 1,
      rationale: "Correlation demonstrates mutual variation but cannot by itself prove that one variable causes changes in the other (spurious correlations or confounding variables may exist).",
      difficulty: "medium",
      sourcePageLocator: "Quantitative Methods, Page 19",
    },
    {
      topic: "Systems Thinking",
      prompt: "In a feedback loop, what characterizes a negative feedback system?",
      choices: [
        "It amplifies changes and drives exponential growth",
        "It counteracts perturbations to promote system stability",
        "It inevitably causes catastrophic failure",
        "It operates only in biological organisms"
      ],
      answerKey: 1,
      rationale: "Negative feedback loops work against incoming disturbances to restore equilibrium or maintain a desired set point (e.g., homeostasis, thermostats).",
      difficulty: "hard",
      sourcePageLocator: "Systems Theory, Page 28",
    },
    {
      topic: "First Principles Thinking",
      prompt: "Explain the concept of First Principles Thinking in your own words. How does it differ from reasoning by analogy?",
      choices: [],
      answerKey: 0,
      rationale: "First principles thinking boils problems down to their most fundamental, indisputable truths and builds solutions up from scratch, rather than copying or iterating on prior analogies.",
      difficulty: "medium",
      questionType: "explain_it_back",
      keyPoints: [
        "Breaking a problem down to fundamental truths",
        "Avoiding assumptions and reasoning by analogy",
        "Building new understanding from basic axioms",
        "Identifying real constraints vs conventional wisdom"
      ],
      sourcePageLocator: "Philosophy of Problem Solving, Page 9",
    },
  ],

  computer_science: [
    {
      topic: "Memory Management",
      prompt: "What is the primary distinction between paging and segmentation in virtual memory systems?",
      choices: [
        "Paging divides memory into fixed-size blocks, whereas segmentation divides memory into variable-sized logical units",
        "Paging is implemented purely in software, while segmentation requires dedicated hardware",
        "Segmentation eliminates all forms of fragmentation, while paging causes heavy external fragmentation",
        "Paging cannot be combined with segmentation in modern MMUs"
      ],
      answerKey: 0,
      rationale: "Paging divides virtual address spaces into uniform fixed-size frames (eliminating external fragmentation), while segmentation partitions code into logical units like routines, stacks, and data segments.",
      difficulty: "medium",
      sourcePageLocator: "Operating Systems Principles, Page 78",
    },
    {
      topic: "Concurrency & Synchronization",
      prompt: "Which condition is NOT one of the four Coffman conditions necessary for a deadlock to occur?",
      choices: [
        "Mutual Exclusion",
        "Preemption",
        "Hold and Wait",
        "Circular Wait"
      ],
      answerKey: 1,
      rationale: "Deadlock requires No Preemption (resources cannot be forcibly reclaimed). If preemption is allowed, deadlocks can be broken or prevented.",
      difficulty: "medium",
      sourcePageLocator: "Concurrent Systems, Page 142",
    },
    {
      topic: "Process Scheduling",
      prompt: "Which CPU scheduling algorithm provides the optimal theoretical minimum average waiting time for a set of stationary processes?",
      choices: [
        "First-Come, First-Served (FCFS)",
        "Shortest Job First (SJF / SRTF)",
        "Round Robin (RR) with small quantum",
        "Multilevel Feedback Queue"
      ],
      answerKey: 1,
      rationale: "Shortest Job First is provably optimal for minimizing average process waiting time because running shorter tasks early reduces the queue delay for subsequent tasks.",
      difficulty: "easy",
      sourcePageLocator: "Processor Architecture & Scheduling, Page 64",
    },
    {
      topic: "Cache Hierarchies",
      prompt: "What problem does a Write-Through cache policy solve compared to a Write-Back policy?",
      choices: [
        "It eliminates memory bus write traffic",
        "It ensures main memory is always consistent with the cache without dirty-line tracking",
        "It provides zero latency on burst writes",
        "It doubles the cache hit ratio for read-heavy workloads"
      ],
      answerKey: 1,
      rationale: "Write-through updates main memory immediately upon every cache write, preventing stale data in memory at the cost of higher bus write traffic.",
      difficulty: "hard",
      sourcePageLocator: "Computer Organization & Design, Page 210",
    },
    {
      topic: "Virtual Memory",
      prompt: "Explain how a Translation Lookaside Buffer (TLB) speeds up virtual memory translation and what happens during a TLB miss.",
      choices: [],
      answerKey: 0,
      rationale: "A TLB is a high-speed hardware cache for page table mappings. On a hit, translation is single-cycle. On a miss, the MMU must walk the page table hierarchy in RAM to find the physical frame and reload the TLB.",
      difficulty: "hard",
      questionType: "explain_it_back",
      keyPoints: [
        "TLB acts as a fast cache for virtual-to-physical address mappings",
        "Avoids multi-level page table traversals in RAM on hit",
        "On miss, a hardware or software page table walk occurs",
        "Page fault happens only if the mapping is absent in RAM entirely"
      ],
      sourcePageLocator: "Virtual Memory Deep Dive, Page 92",
    },
  ],

  business_studies: [
    {
      topic: "Principles of Management",
      prompt: "According to Henri Fayol, what does the principle of 'Unity of Command' dictate?",
      choices: [
        "All decisions must be authorized by a committee",
        "An employee should receive orders from and be accountable to only one superior",
        "All departments must have identical performance metrics",
        "Salaries across equal ranks must be strictly standardized"
      ],
      answerKey: 1,
      rationale: "Unity of command states that having more than one direct supervisor leads to conflicting orders, diminished accountability, and operational confusion.",
      difficulty: "easy",
      sourcePageLocator: "Management Principles, Page 15",
    },
    {
      topic: "Business Environment",
      prompt: "Which component of the PESTLE framework evaluates government tax policy, trade tariffs, and fiscal incentives?",
      choices: [
        "Economic factors",
        "Political factors",
        "Social factors",
        "Legal factors"
      ],
      answerKey: 1,
      rationale: "Political factors assess the extent to which government interventions, policies, trade restrictions, and political stability impact business operations.",
      difficulty: "medium",
      sourcePageLocator: "Strategic Management, Page 33",
    },
    {
      topic: "Financial Planning",
      prompt: "What is the primary objective of working capital management?",
      choices: [
        "Maximizing long-term debt issuance",
        "Ensuring the firm can continue operations with sufficient cash flow to satisfy short-term debt and upcoming operational expenses",
        "Eliminating all accounts receivable",
        "Replacing equity with retained earnings"
      ],
      answerKey: 1,
      rationale: "Working capital management balances current assets and current liabilities to ensure liquidity while avoiding idle or unprofitable cash reserves.",
      difficulty: "medium",
      sourcePageLocator: "Corporate Finance Basics, Page 88",
    },
    {
      topic: "Marketing Strategy",
      prompt: "In market segmentation, what differentiates psychographic segmentation from demographic segmentation?",
      choices: [
        "Psychographic focuses on geography and climate",
        "Psychographic focuses on customer lifestyles, values, attitudes, and personality traits",
        "Psychographic relies strictly on income brackets and age cohorts",
        "Psychographic applies only to business-to-business commerce"
      ],
      answerKey: 1,
      rationale: "Demographics measure quantifiable traits (age, gender, income), whereas psychographics explore psychological attributes including lifestyle choices and consumer values.",
      difficulty: "easy",
      sourcePageLocator: "Principles of Marketing, Page 47",
    },
    {
      topic: "Business Environment",
      prompt: "Explain the importance of understanding the business environment for an organization trying to launch a new product.",
      choices: [],
      answerKey: 0,
      rationale: "Understanding the external and internal business environment allows firms to identify market opportunities, anticipate regulatory/economic threats, assess competitive advantages, and align product features with consumer demand.",
      difficulty: "medium",
      questionType: "explain_it_back",
      keyPoints: [
        "Identification of market opportunities and early mover advantages",
        "Anticipating threats from competitors, regulations, and economic shifts",
        "Aligning resources and product positioning with market demand",
        "Formulating flexible strategies that adapt to environmental uncertainty"
      ],
      sourcePageLocator: "Business Strategy Foundations, Page 22",
    },
  ],

  mathematics: [
    {
      topic: "Linear Algebra",
      prompt: "What does it mean if the determinant of a square matrix A is equal to zero?",
      choices: [
        "The matrix is an identity matrix",
        "The matrix is non-invertible (singular) and its column vectors are linearly dependent",
        "All eigenvalues of the matrix must be positive",
        "The matrix represents an orthogonal transformation"
      ],
      answerKey: 1,
      rationale: "A zero determinant indicates that the transformation collapses space into a lower dimension, meaning columns are linearly dependent and no inverse matrix exists.",
      difficulty: "medium",
      sourcePageLocator: "Linear Algebra & Applications, Page 52",
    },
    {
      topic: "Calculus",
      prompt: "By the Mean Value Theorem, if f(x) is continuous on [a, b] and differentiable on (a, b), what is guaranteed to exist?",
      choices: [
        "A point c where f(c) = 0",
        "A point c in (a, b) such that f'(c) = [f(b) - f(a)] / (b - a)",
        "An inflection point in [a, b]",
        "An asymptote at x = c"
      ],
      answerKey: 1,
      rationale: "The Mean Value Theorem states that there is at least one point c where the instantaneous rate of change equals the average rate of change over the interval.",
      difficulty: "medium",
      sourcePageLocator: "Calculus: Single Variable, Page 118",
    },
    {
      topic: "Probability & Statistics",
      prompt: "According to the Central Limit Theorem, what happens to the distribution of sample means as sample size n increases?",
      choices: [
        "It becomes uniform regardless of variance",
        "It approaches a normal distribution regardless of the underlying population's shape",
        "Its standard error increases proportionally with n",
        "It matches the exact skewness of the original population"
      ],
      answerKey: 1,
      rationale: "The Central Limit Theorem proves that the sum or mean of a large number of independent random variables will be approximately normally distributed, even if the parent distribution is non-normal.",
      difficulty: "easy",
      sourcePageLocator: "Introduction to Probability, Page 164",
    },
    {
      topic: "Discrete Mathematics",
      prompt: "In graph theory, what is an Eulerian circuit?",
      choices: [
        "A cycle that visits every vertex exactly once",
        "A closed trail that visits every edge of the graph exactly once",
        "A tree that spans all connected components",
        "A path with the minimal total edge weight"
      ],
      answerKey: 1,
      rationale: "An Eulerian circuit traverses every edge exactly once and returns to the starting vertex. (A cycle visiting every vertex once is a Hamiltonian cycle).",
      difficulty: "hard",
      sourcePageLocator: "Graph Theory Foundations, Page 85",
    },
    {
      topic: "Eigenvalues & Eigenvectors",
      prompt: "Explain what an eigenvector and its corresponding eigenvalue represent geometrically when a linear transformation is applied.",
      choices: [],
      answerKey: 0,
      rationale: "Geometrically, an eigenvector is a non-zero vector whose direction does not change under the transformation—it only gets scaled by a factor known as the eigenvalue.",
      difficulty: "hard",
      questionType: "explain_it_back",
      keyPoints: [
        "Vector's direction remains along the same span/line",
        "Transformation only scales, shrinks, or reverses the vector",
        "The scaling multiplier is the eigenvalue lambda",
        "Fundamental to understanding principle axes, vibration modes, and dimensionality reduction"
      ],
      sourcePageLocator: "Geometric Linear Algebra, Page 104",
    },
  ],
};

/**
 * Returns a tailored set of quiz questions based on subject, difficulty, count, and mode.
 */
export function generateQuizQuestionsForSubject(params: {
  subjectId: string;
  subjectTitle?: string;
  difficulty?: QuizDifficulty;
  questionCount?: number;
  mode?: AssessmentMode;
}): QuizQuestion[] {
  const {
    subjectTitle = "",
    difficulty = "medium",
    questionCount = 5,
    mode = "standard",
  } = params;

  // Determine category based on title keyword
  const lowerTitle = subjectTitle.toLowerCase();
  let poolKey = "general";
  if (
    lowerTitle.includes("os") ||
    lowerTitle.includes("operating") ||
    lowerTitle.includes("computer") ||
    lowerTitle.includes("code") ||
    lowerTitle.includes("data") ||
    lowerTitle.includes("software") ||
    lowerTitle.includes("program") ||
    lowerTitle.includes("c prog") ||
    lowerTitle.includes("developer") ||
    lowerTitle.includes("algorithm") ||
    lowerTitle.startsWith("c ") ||
    lowerTitle === "c"
  ) {
    poolKey = "computer_science";
  } else if (
    lowerTitle.includes("business") ||
    lowerTitle.includes("management") ||
    lowerTitle.includes("economics") ||
    lowerTitle.includes("marketing") ||
    lowerTitle.includes("finance")
  ) {
    poolKey = "business_studies";
  } else if (
    lowerTitle.includes("math") ||
    lowerTitle.includes("algebra") ||
    lowerTitle.includes("calculus") ||
    lowerTitle.includes("stat")
  ) {
    poolKey = "mathematics";
  }

  const selectedPool = QUESTION_BANK[poolKey] || QUESTION_BANK.general;
  const generalPool = QUESTION_BANK.general;
  const combined = [...selectedPool, ...generalPool];

  // Filter based on mode
  let filtered: QuestionTemplate[] = [];
  if (mode === "explain_it_back") {
    // Prefer explain it back templates
    filtered = combined.filter((q) => q.questionType === "explain_it_back");
    if (filtered.length < questionCount) {
      // Add questions with synthetic explain it back format
      const additional = combined.filter((q) => q.questionType !== "explain_it_back").map((q) => ({
        ...q,
        prompt: `Explain the concept of "${q.topic}" in your own words. Why is it significant?`,
        questionType: "explain_it_back" as const,
        keyPoints: [q.rationale.slice(0, 80), "Fundamental definition", "Practical significance"],
      }));
      filtered = [...filtered, ...additional];
    }
  } else {
    // Standard or adaptive MCQ
    filtered = combined.filter((q) => q.questionType !== "explain_it_back");
    if (difficulty) {
      const matchDiff = filtered.filter((q) => q.difficulty === difficulty);
      const otherDiff = filtered.filter((q) => q.difficulty !== difficulty);
      filtered = [...matchDiff, ...otherDiff];
    }
  }

  // De-duplicate prompts
  const seenPrompts = new Set<string>();
  const uniqueTemplates: QuestionTemplate[] = [];
  for (const t of filtered) {
    if (!seenPrompts.has(t.prompt)) {
      seenPrompts.add(t.prompt);
      uniqueTemplates.push(t);
    }
  }

  const slice = uniqueTemplates.slice(0, questionCount);
  const assessmentId = `quiz-${Date.now()}`;

  return slice.map((t, idx) => ({
    id: `q-${assessmentId}-${idx + 1}`,
    assessmentId,
    version: 1,
    topic: t.topic,
    prompt: t.prompt,
    choices: t.choices,
    answerKey: t.answerKey,
    rationale: t.rationale,
    difficulty: t.difficulty,
    questionType: t.questionType || "mcq",
    keyPoints: t.keyPoints,
    sourcePageLocator: t.sourcePageLocator,
  }));
}
