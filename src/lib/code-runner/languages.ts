/**
 * Shared language registry and alias normalization for Comega Code Runner.
 * Used by both client components (to decide browser vs server execution and
 * display labels) and `/api/run` (to validate and map to Judge0 /languages).
 */

export type RunnerLanguage =
  | "python"
  | "javascript"
  | "typescript"
  | "java"
  | "c"
  | "cpp"
  | "csharp"
  | "go"
  | "rust"
  | "kotlin"
  | "swift"
  | "ruby"
  | "php"
  | "bash"
  | "sql";

export interface RunnerLanguageSpec {
  id: RunnerLanguage;
  label: string;
  ext: string;
  browserSupported: boolean;
  compiled: boolean;
  /** Ordered substrings to match against Judge0 GET /languages `name`. */
  judge0Patterns: string[];
}

export const RUNNER_LANGUAGES: RunnerLanguageSpec[] = [
  {
    id: "python",
    label: "Python",
    ext: "py",
    browserSupported: true,
    compiled: false,
    judge0Patterns: ["Python (3", "Python 3", "Python"],
  },
  {
    id: "javascript",
    label: "JavaScript",
    ext: "js",
    browserSupported: true,
    compiled: false,
    judge0Patterns: ["JavaScript (Node", "JavaScript"],
  },
  {
    id: "typescript",
    label: "TypeScript",
    ext: "ts",
    browserSupported: true,
    compiled: false,
    judge0Patterns: ["TypeScript"],
  },
  {
    id: "java",
    label: "Java",
    ext: "java",
    browserSupported: false,
    compiled: true,
    judge0Patterns: ["Java (OpenJDK", "Java ("],
  },
  {
    id: "c",
    label: "C",
    ext: "c",
    browserSupported: false,
    compiled: true,
    judge0Patterns: ["C (GCC", "C (Clang", "C ("],
  },
  {
    id: "cpp",
    label: "C++",
    ext: "cpp",
    browserSupported: false,
    compiled: true,
    judge0Patterns: ["C++ (GCC", "C++ (Clang", "C++ ("],
  },
  {
    id: "csharp",
    label: "C#",
    ext: "cs",
    browserSupported: false,
    compiled: true,
    judge0Patterns: ["C# (", "C#"],
  },
  {
    id: "go",
    label: "Go",
    ext: "go",
    browserSupported: false,
    compiled: true,
    judge0Patterns: ["Go ("],
  },
  {
    id: "rust",
    label: "Rust",
    ext: "rs",
    browserSupported: false,
    compiled: true,
    judge0Patterns: ["Rust ("],
  },
  {
    id: "kotlin",
    label: "Kotlin",
    ext: "kt",
    browserSupported: false,
    compiled: true,
    judge0Patterns: ["Kotlin"],
  },
  {
    id: "swift",
    label: "Swift",
    ext: "swift",
    browserSupported: false,
    compiled: true,
    judge0Patterns: ["Swift"],
  },
  {
    id: "ruby",
    label: "Ruby",
    ext: "rb",
    browserSupported: false,
    compiled: false,
    judge0Patterns: ["Ruby"],
  },
  {
    id: "php",
    label: "PHP",
    ext: "php",
    browserSupported: false,
    compiled: false,
    judge0Patterns: ["PHP"],
  },
  {
    id: "bash",
    label: "Bash",
    ext: "sh",
    browserSupported: false,
    compiled: false,
    judge0Patterns: ["Bash"],
  },
  {
    id: "sql",
    label: "SQL (SQLite)",
    ext: "sql",
    browserSupported: false,
    compiled: false,
    judge0Patterns: ["SQL (SQLite", "SQLite", "SQL"],
  },
];

export const RUNNER_SUPPORTED_LANGUAGES = new Set<string>(
  RUNNER_LANGUAGES.map((item) => item.id)
);

const ALIAS_MAP: Record<string, RunnerLanguage> = {
  python: "python",
  py: "python",
  python3: "python",
  py3: "python",
  javascript: "javascript",
  js: "javascript",
  node: "javascript",
  nodejs: "javascript",
  typescript: "typescript",
  ts: "typescript",
  java: "java",
  c: "c",
  cpp: "cpp",
  "c++": "cpp",
  cc: "cpp",
  cxx: "cpp",
  csharp: "csharp",
  cs: "csharp",
  "c#": "csharp",
  go: "go",
  golang: "go",
  rust: "rust",
  rs: "rust",
  kotlin: "kotlin",
  kt: "kotlin",
  swift: "swift",
  ruby: "ruby",
  rb: "ruby",
  php: "php",
  bash: "bash",
  sh: "bash",
  shell: "bash",
  zsh: "bash",
  sql: "sql",
  sqlite: "sql",
  sqlite3: "sql",
};

export function normalizeRunnerLanguage(raw?: string | null): RunnerLanguage | null {
  if (!raw) return null;
  const key = raw.trim().toLowerCase();
  return ALIAS_MAP[key] ?? null;
}

export function getRunnerLanguageSpec(language: string | null | undefined): RunnerLanguageSpec | null {
  const normalized = normalizeRunnerLanguage(language);
  if (!normalized) return null;
  return RUNNER_LANGUAGES.find((item) => item.id === normalized) ?? null;
}

export function codeNeedsInput(code: string): boolean {
  return /\b(input|readline|prompt|scanf|fgets|gets|read_line|readLine)\s*\(|\bcin\s*>>|\bnew\s+Scanner\s*\(|\bfmt\.Scan(?:f|ln)?\s*\(|\bread\s+-[a-z]*\b/i.test(
    code
  );
}
