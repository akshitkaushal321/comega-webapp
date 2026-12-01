/**
 * Lightweight, dependency-free syntax highlighter for the AI Tutor.
 *
 * The goal is accurate, readable highlighting for the languages that show up in
 * chat answers without pulling in a heavy grammar engine. Everything is a plain
 * character scanner so the exact source text (indentation, spacing, special
 * characters) is preserved — we only ever wrap substrings in styled spans.
 */

export type TokenType =
  | "plain"
  | "comment"
  | "string"
  | "number"
  | "keyword"
  | "literal"
  | "type"
  | "function"
  | "property"
  | "operator"
  | "punct"
  | "tag"
  | "attr";

export interface Token {
  text: string;
  type: TokenType;
}

/** Restrained, modern dark palette anchored on Comega's violet/blue accents. */
export const TOKEN_COLORS: Record<TokenType, string> = {
  plain: "#D6D6DB",
  comment: "#7C7C85",
  string: "#A5D6A7",
  number: "#E5C07B",
  keyword: "#B9A6F2",
  literal: "#79B8FF",
  type: "#7FD1C8",
  function: "#79B8FF",
  property: "#8FC0FF",
  operator: "#B6B6BE",
  punct: "#9A9AA2",
  tag: "#E39A9A",
  attr: "#E5C07B",
};

const set = (value: string): Set<string> =>
  new Set(value.trim().split(/\s+/).filter(Boolean));

interface LangConfig {
  lineComments: string[];
  blockComments: Array<[string, string]>;
  strings: string[];
  keywords: Set<string>;
  types: Set<string>;
  literals: Set<string>;
  caseInsensitive?: boolean;
}

const JS_KEYWORDS = set(`
  const let var function return if else for while do switch case break continue
  class extends new super import from export default async await yield try catch
  finally throw typeof instanceof in of delete void this get set static
`);
const JS_TYPES = set(`
  Array Object String Number Boolean Symbol Promise Map Set WeakMap WeakSet Date
  RegExp Error JSON Math Reflect console window document globalThis
`);
const JS_LITERALS = set(`true false null undefined NaN Infinity`);

const TS_EXTRA = set(`
  interface type enum implements declare namespace abstract readonly public
  private protected keyof infer is as satisfies never unknown any string number
  boolean object symbol bigint
`);

const PY_KEYWORDS = set(`
  def return if elif else for while break continue pass import from as class
  try except finally raise with lambda yield global nonlocal assert del in is not
  and or async await match case
`);
const PY_TYPES = set(`
  int float str bool list dict set tuple bytes bytearray complex object type
  Exception ValueError TypeError KeyError IndexError print len range enumerate
  zip map filter open super self
`);
const PY_LITERALS = set(`True False None`);

const C_KEYWORDS = set(`
  int char float double void long short signed unsigned const static extern
  struct union enum typedef return if else for while do switch case break
  continue goto sizeof default volatile register inline restrict class public
  private protected virtual override template typename namespace using new
  delete this nullptr true false
`);
const C_TYPES = set(`
  bool size_t ssize_t int8_t int16_t int32_t int64_t uint8_t uint16_t uint32_t
  uint64_t string wstring vector map set unordered_map unordered_set pair
  std cout cin endl printf malloc free
`);

const GO_KEYWORDS = set(`
  func package import return if else for range switch case default break
  continue go defer select chan struct interface map var const type fallthrough
  goto
`);
const GO_TYPES = set(`
  string int int8 int16 int32 int64 uint uint8 uint16 uint32 uint64 float32
  float64 bool byte rune error complex64 complex128
`);
const GO_LITERALS = set(`true false nil iota`);

const RUST_KEYWORDS = set(`
  fn let mut const static struct enum trait impl for while loop if else match
  return break continue use mod pub crate super self Self where as in ref move
  async await dyn unsafe extern type
`);
const RUST_TYPES = set(`
  i8 i16 i32 i64 i128 u8 u16 u32 u64 u128 f32 f64 usize isize bool char str
  String Vec Option Result Box Rc Arc RefCell HashMap HashSet
`);
const RUST_LITERALS = set(`true false None Some Ok Err`);

const RUBY_KEYWORDS = set(`
  def end if elsif else unless while until for in do then return yield class
  module begin rescue ensure raise require require_relative attr_accessor attr_reader
  attr_writer puts print lambda proc self super nil and or not
`);
const RUBY_LITERALS = set(`true false nil`);

const JAVA_KEYWORDS = set(`
  public private protected class interface extends implements static final void
  return if else for while do switch case break continue new try catch finally
  throw throws import package abstract synchronized volatile transient native
  instanceof this super enum record var
`);
const JAVA_TYPES = set(`
  int long short byte float double boolean char String Integer Long Double
  Boolean Character Object List Map Set ArrayList HashMap HashSet Optional
  System Math Arrays
`);
const JAVA_LITERALS = set(`true false null`);

const PHP_KEYWORDS = set(`
  function return if else elseif for foreach while do switch case break continue
  class interface trait extends implements public private protected static new
  echo print require include require_once include_once namespace use try catch
  finally throw async await fn match
`);
const PHP_TYPES = set(`int float string bool array object callable iterable void null`);
const PHP_LITERALS = set(`true false null TRUE FALSE NULL`);

const SQL_KEYWORDS = set(`
  select from where insert into values update set delete create table alter drop
  join inner left right outer full on as and or not null is in like between
  group by order having limit offset distinct union all case when then else end
  primary key foreign references default index view with recursive exists asc desc
`);
const SQL_TYPES = set(`
  int integer bigint smallint decimal numeric float real double char varchar text
  date datetime timestamp boolean blob json uuid serial
`);
const SQL_LITERALS = set(`true false null`);

const BASH_KEYWORDS = set(`
  if then else elif fi for while until do done case esac function select time
  return break continue exit export local readonly declare typeset unset shift
  source alias echo printf read cd set eval exec trap
`);
const BASH_TYPES = set(``);
const BASH_LITERALS = set(`true false`);

const YAML_KEYWORDS = set(`true false null yes no on off null`);
const YAML_LITERALS = set(`true false null yes no on off`);

const GENERIC: Record<string, LangConfig> = {
  javascript: { lineComments: ["//"], blockComments: [["/*", "*/"]], strings: ['"', "'", "`"], keywords: JS_KEYWORDS, types: JS_TYPES, literals: JS_LITERALS },
  typescript: { lineComments: ["//"], blockComments: [["/*", "*/"]], strings: ['"', "'", "`"], keywords: new Set([...JS_KEYWORDS, ...TS_EXTRA]), types: new Set([...JS_TYPES, ...TS_EXTRA]), literals: JS_LITERALS },
  python: { lineComments: ["#"], blockComments: [], strings: ['"', "'"], keywords: PY_KEYWORDS, types: PY_TYPES, literals: PY_LITERALS },
  java: { lineComments: ["//"], blockComments: [["/*", "*/"]], strings: ['"', "'"], keywords: JAVA_KEYWORDS, types: JAVA_TYPES, literals: JAVA_LITERALS },
  c: { lineComments: ["//"], blockComments: [["/*", "*/"]], strings: ['"', "'"], keywords: C_KEYWORDS, types: C_TYPES, literals: JS_LITERALS },
  cpp: { lineComments: ["//"], blockComments: [["/*", "*/"]], strings: ['"', "'"], keywords: C_KEYWORDS, types: C_TYPES, literals: JS_LITERALS },
  csharp: { lineComments: ["//", "///"], blockComments: [["/*", "*/"]], strings: ['"', "'"], keywords: new Set([...JAVA_KEYWORDS, ...set(`using namespace bool string int uint long ulong short ushort byte sbyte decimal object var async await get set value partial where select from in is as out ref params typeof sizeof nameof when`)]), types: new Set([...JAVA_TYPES, ...set(`Task List Dictionary IEnumerable String Exception Guid DateTime`)]), literals: set(`true false null`) },
  go: { lineComments: ["//"], blockComments: [["/*", "*/"]], strings: ['"', "'", "`"], keywords: GO_KEYWORDS, types: GO_TYPES, literals: GO_LITERALS },
  rust: { lineComments: ["//", "///", "//!"] , blockComments: [["/*", "*/"]], strings: ['"', "'"], keywords: RUST_KEYWORDS, types: RUST_TYPES, literals: RUST_LITERALS },
  ruby: { lineComments: ["#"], blockComments: [], strings: ['"', "'"], keywords: RUBY_KEYWORDS, types: set(``), literals: RUBY_LITERALS },
  php: { lineComments: ["//", "#"], blockComments: [["/*", "*/"]], strings: ['"', "'"], keywords: PHP_KEYWORDS, types: PHP_TYPES, literals: PHP_LITERALS },
  sql: { lineComments: ["--"], blockComments: [["/*", "*/"]], strings: ["'", '"'], keywords: SQL_KEYWORDS, types: SQL_TYPES, literals: SQL_LITERALS, caseInsensitive: true },
  bash: { lineComments: ["#"], blockComments: [], strings: ['"', "'", "`"], keywords: BASH_KEYWORDS, types: BASH_TYPES, literals: BASH_LITERALS },
  yaml: { lineComments: ["#"], blockComments: [], strings: ['"', "'"], keywords: YAML_KEYWORDS, types: set(``), literals: YAML_LITERALS },
  kotlin: { lineComments: ["//"], blockComments: [["/*", "*/"]], strings: ['"', "'"], keywords: new Set([...JAVA_KEYWORDS, ...set(`fun val var object companion data sealed internal override open suspend init constructor by lazy out in is as when`)]), types: new Set([...JAVA_TYPES, ...set(`Unit Any Nothing Pair Triple List MutableList`)]), literals: set(`true false null`) },
  swift: { lineComments: ["//"], blockComments: [["/*", "*/"]], strings: ['"'], keywords: set(`func let var if else guard switch case for while repeat in return import class struct enum protocol extension where as is try catch throw throws async await deinit init self super mutating override public private internal fileprivate open static final lazy weak unowned`), types: set(`Int Double Float Bool String Array Dictionary Set Optional Character Any AnyObject Void`), literals: set(`true false nil`) },
  lua: { lineComments: ["--"], blockComments: [["--[[", "]]"]], strings: ['"', "'"], keywords: set(`function end if then else elseif for while do repeat until return local break in and or not nil true false`), types: set(``), literals: set(`nil true false`) },
  dart: { lineComments: ["//"], blockComments: [["/*", "*/"]], strings: ['"', "'"], keywords: new Set([...JS_KEYWORDS, ...set(`var final late abstract show hide factory get set required covariant external`)]), types: new Set([...JS_TYPES, ...set(`int double num dynamic Runes`)]), literals: set(`true false null`) },
};

const ALIASES: Record<string, string> = {
  js: "javascript", jsx: "javascript", mjs: "javascript", cjs: "javascript", node: "javascript",
  ts: "typescript", tsx: "typescript", typescriptreact: "typescript",
  py: "python", python3: "python",
  rb: "ruby", ruby2: "ruby",
  sh: "bash", shell: "bash", zsh: "bash", console: "bash", shellscript: "bash",
  "c++": "cpp", cxx: "cpp", cc: "cpp", hpp: "cpp", h: "c", hh: "c",
  cs: "csharp", "c#": "csharp", dotnet: "csharp",
  golang: "go", rs: "rust",
  "objective-c": "c", objectivec: "c",
  kt: "kotlin", kotlinlang: "kotlin",
  yml: "yaml",
  json: "json", jsonc: "json", json5: "json",
  html: "html", xml: "html", svg: "html", vue: "html", svelte: "html", htm: "html",
  css: "css", scss: "css", sass: "css", less: "css",
  md: "markdown", markdown: "markdown",
  sql: "sql", mysql: "sql", postgres: "sql", postgresql: "sql", sqlite: "sql",
  plaintext: "plaintext", text: "plaintext", txt: "plaintext", "": "plaintext",
};

/** Map a fence label (js, py, c++, …) to a canonical language id, or null. */
export function normalizeLanguage(label: string): string | null {
  const key = label.trim().toLowerCase().replace(/^language-/, "");
  if (!key) return null;
  if (ALIASES[key]) return ALIASES[key];
  if (GENERIC[key]) return key;
  if (["json", "html", "css", "markdown", "plaintext"].includes(key)) return key;
  return null;
}

/** Best-effort language detection when a fence has no label. */
export function detectLanguage(code: string): string | null {
  const sample = code.slice(0, 4000);
  const trimmed = sample.trim();

  if (!trimmed) return null;
  if (/^[{[]/.test(trimmed) && /["']?\s*:\s*/.test(sample)) {
    try {
      JSON.parse(trimmed);
      return "json";
    } catch {
      /* not strict JSON, fall through */
    }
  }
  if (/^<!doctype html/i.test(trimmed) || /<html[\s>]/i.test(sample) || /<\/?[a-z][\w-]*(\s[^>]*)?\/?>/i.test(sample)) {
    if (/<\?xml/i.test(sample) || /<svg[\s>]/i.test(sample)) return "html";
    if (/(class|id)=/.test(sample) && /\{[\s\S]*:[\s\S]*\}/.test(sample) && !/;/.test(sample)) return "css";
    return "html";
  }
  if (/^<\?php/i.test(trimmed)) return "php";
  if (/#include\s*[<"]/.test(sample) || /\bstd::\b/.test(sample)) return "cpp";
  if (/\busing\s+System\b/.test(sample) || /\bnamespace\s+[\w.]+\s*\{/.test(sample)) return "csharp";
  if (/\bfunc\s+\w+\s*\(/.test(sample) && /\bpackage\s+\w+/.test(sample)) return "go";
  if (/\bfn\s+\w+\s*\(/.test(sample) && /->/.test(sample)) return "rust";
  if (/\bdef\s+\w+\s*\([^)]*\)\s*:/.test(sample) && !/;/.test(sample)) return "python";
  if (/\b(public|private|protected)\s+(static\s+)?(class|void|int|String)\b/.test(sample)) return "java";
  if (/\b(select|insert|update|delete)\b/i.test(sample) && /\b(from|into|where|table)\b/i.test(sample)) return "sql";
  if (/^#!\/.*\b(bash|sh|zsh)\b/.test(trimmed)) return "bash";
  if (/\b(const|let|var)\s+\w+\s*=/.test(sample) || /=>/.test(sample) || /\bfunction\s+\w*\s*\(/.test(sample)) {
    return /:\s*(string|number|boolean|void|any)\b/.test(sample) || /\binterface\s+\w+/.test(sample) ? "typescript" : "javascript";
  }
  if (/^[\s\S]*\{[\s\S]*:[\s\S]*;/.test(sample) && !/^\s*(def|class|function|const|let|var|import|from|if|for|while)\b/.test(sample)) return "css";
  if (/^\s*[\w-]+:\s*\S/m.test(sample) && !/[{;]/.test(sample)) return "yaml";
  return null;
}

/** Resolve the language to highlight with: explicit label wins, then detection. */
export function resolveLanguage(label: string, code: string): string {
  return normalizeLanguage(label) ?? detectLanguage(code) ?? "plaintext";
}

const DISPLAY_NAMES: Record<string, string> = {
  javascript: "JavaScript", typescript: "TypeScript", python: "Python",
  java: "Java", c: "C", cpp: "C++", csharp: "C#", go: "Go", rust: "Rust",
  ruby: "Ruby", php: "PHP", sql: "SQL", bash: "Bash", yaml: "YAML",
  kotlin: "Kotlin", swift: "Swift", lua: "Lua", dart: "Dart",
  json: "JSON", html: "HTML", css: "CSS", markdown: "Markdown",
  plaintext: "Code",
};

/** Human-friendly label for the code block header. */
export function languageLabel(id: string): string {
  return DISPLAY_NAMES[id] ?? (id ? id.charAt(0).toUpperCase() + id.slice(1) : "Code");
}

const IDENT_START = /[A-Za-z_$]/;
const IDENT_PART = /[A-Za-z0-9_$]/;
const DIGIT = /[0-9]/;
const OPERATOR_CHARS = "+-*/%=<>!&|^~?:";
const PUNCT_CHARS = "{}()[];,.";

function isSpace(ch: string): boolean {
  return ch === " " || ch === "\t";
}

/** Generic C-family / scripting scanner driven by a per-language config. */
function tokenizeGeneric(code: string, cfg: LangConfig): Token[] {
  const tokens: Token[] = [];
  const n = code.length;
  let i = 0;

  const push = (text: string, type: TokenType) => {
    if (text) tokens.push({ text, type });
  };

  while (i < n) {
    const ch = code[i];

    // Block comments
    let handled = false;
    for (const [open, close] of cfg.blockComments) {
      if (code.startsWith(open, i)) {
        const end = code.indexOf(close, i + open.length);
        const stop = end === -1 ? n : end + close.length;
        push(code.slice(i, stop), "comment");
        i = stop;
        handled = true;
        break;
      }
    }
    if (handled) continue;

    // Line comments
    for (const lc of cfg.lineComments) {
      if (code.startsWith(lc, i)) {
        const end = code.indexOf("\n", i);
        const stop = end === -1 ? n : end;
        push(code.slice(i, stop), "comment");
        i = stop;
        handled = true;
        break;
      }
    }
    if (handled) continue;

    // Strings (with triple-quote support for Python-style docstrings)
    if (cfg.strings.includes(ch)) {
      const quote = ch;
      const triple = code.startsWith(quote.repeat(3), i);
      const delim = triple ? quote.repeat(3) : quote;
      let j = i + delim.length;
      let value = code.slice(i, j);
      while (j < n) {
        if (code[j] === "\\" && !triple) {
          value += code[j] + (code[j + 1] ?? "");
          j += 2;
          continue;
        }
        if (code.startsWith(delim, j)) {
          value += delim;
          j += delim.length;
          break;
        }
        value += code[j];
        j += 1;
      }
      push(value, "string");
      i = j;
      continue;
    }

    // Numbers (decimal, hex, binary, octal, floats, exponents, separators)
    if (DIGIT.test(ch) || (ch === "." && DIGIT.test(code[i + 1] ?? ""))) {
      let j = i;
      let num = "";
      if (ch === "0" && /[xXoObB]/.test(code[i + 1] ?? "")) {
        num += code[j] + code[j + 1];
        j += 2;
        while (j < n && /[0-9a-fA-F_]/.test(code[j])) {
          num += code[j];
          j += 1;
        }
      } else {
        while (j < n && /[0-9._]/.test(code[j])) {
          num += code[j];
          j += 1;
        }
        if (code[j] === "e" || code[j] === "E") {
          num += code[j];
          j += 1;
          if (code[j] === "+" || code[j] === "-") {
            num += code[j];
            j += 1;
          }
          while (j < n && DIGIT.test(code[j])) {
            num += code[j];
            j += 1;
          }
        }
      }
      push(num, "number");
      i = j;
      continue;
    }

    // Identifiers / keywords / types / function calls / properties
    if (IDENT_START.test(ch)) {
      let j = i;
      let id = "";
      while (j < n && IDENT_PART.test(code[j])) {
        id += code[j];
        j += 1;
      }
      const probe = cfg.caseInsensitive ? id.toLowerCase() : id;
      let type: TokenType = "plain";
      if (cfg.keywords.has(probe)) type = "keyword";
      else if (cfg.literals.has(probe)) type = "literal";
      else if (cfg.types.has(probe)) type = "type";
      else {
        let k = j;
        while (k < n && isSpace(code[k])) k += 1;
        if (code[k] === "(") type = "function";
        else {
          let p = i - 1;
          while (p >= 0 && isSpace(code[p])) p -= 1;
          if (code[p] === "." || code[p] === ":" || code[p] === "-" || code[p] === ">") type = "property";
        }
      }
      push(id, type);
      i = j;
      continue;
    }

    // Operators (grouped) and punctuation
    if (OPERATOR_CHARS.includes(ch)) {
      let j = i;
      let op = "";
      while (j < n && OPERATOR_CHARS.includes(code[j])) {
        op += code[j];
        j += 1;
      }
      push(op, "operator");
      i = j;
      continue;
    }
    if (PUNCT_CHARS.includes(ch)) {
      push(ch, "punct");
      i += 1;
      continue;
    }

    // Whitespace and anything else stays verbatim.
    push(ch, "plain");
    i += 1;
  }

  return tokens;
}

/** JSON: object keys are distinguished from string values. */
function tokenizeJson(code: string): Token[] {
  const tokens: Token[] = [];
  const n = code.length;
  let i = 0;
  const push = (text: string, type: TokenType) => {
    if (text) tokens.push({ text, type });
  };

  while (i < n) {
    const ch = code[i];
    if (ch === '"') {
      let j = i + 1;
      let value = '"';
      while (j < n) {
        if (code[j] === "\\") {
          value += code[j] + (code[j + 1] ?? "");
          j += 2;
          continue;
        }
        value += code[j];
        j += 1;
        if (code[j - 1] === '"') break;
      }
      let k = j;
      while (k < n && isSpace(code[k])) k += 1;
      push(value, code[k] === ":" ? "property" : "string");
      i = j;
      continue;
    }
    if (DIGIT.test(ch) || (ch === "-" && DIGIT.test(code[i + 1] ?? ""))) {
      let j = i;
      let num = "";
      while (j < n && /[0-9eE+\-.]/.test(code[j])) {
        num += code[j];
        j += 1;
      }
      push(num, "number");
      i = j;
      continue;
    }
    if (IDENT_START.test(ch)) {
      let j = i;
      let id = "";
      while (j < n && IDENT_PART.test(code[j])) {
        id += code[j];
        j += 1;
      }
      push(id, /^(true|false|null)$/.test(id) ? "literal" : "plain");
      i = j;
      continue;
    }
    if (PUNCT_CHARS.includes(ch) || ch === ":") {
      push(ch, "punct");
      i += 1;
      continue;
    }
    push(ch, "plain");
    i += 1;
  }
  return tokens;
}

/** HTML/XML: tags, attribute names, attribute strings and comments. */
function tokenizeMarkup(code: string): Token[] {
  const tokens: Token[] = [];
  const n = code.length;
  let i = 0;
  const push = (text: string, type: TokenType) => {
    if (text) tokens.push({ text, type });
  };

  while (i < n) {
    if (code.startsWith("<!--", i)) {
      const end = code.indexOf("-->", i + 4);
      const stop = end === -1 ? n : end + 3;
      push(code.slice(i, stop), "comment");
      i = stop;
      continue;
    }
    if (code[i] === "<") {
      let j = i + 1;
      let closing = "";
      if (code[j] === "/") {
        closing = "</";
        j += 1;
      }
      push(closing || "<", "punct");
      // Tag name
      let name = "";
      while (j < n && /[A-Za-z0-9:-]/.test(code[j])) {
        name += code[j];
        j += 1;
      }
      push(name, "tag");
      i = j;
      // Attributes until the closing bracket
      while (i < n && code[i] !== ">") {
        const c = code[i];
        if (isSpace(c)) {
          push(c, "plain");
          i += 1;
          continue;
        }
        if (c === '"' || c === "'") {
          const quote = c;
          let v = c;
          let k = i + 1;
          while (k < n) {
            v += code[k];
            k += 1;
            if (code[k - 1] === quote) break;
          }
          push(v, "string");
          i = k;
          continue;
        }
        if (IDENT_START.test(c)) {
          let k = i;
          let attr = "";
          while (k < n && /[A-Za-z0-9_:.-]/.test(code[k])) {
            attr += code[k];
            k += 1;
          }
          push(attr, "attr");
          i = k;
          continue;
        }
        if (c === "=" || c === "/") {
          push(c, "punct");
          i += 1;
          continue;
        }
        push(c, "plain");
        i += 1;
      }
      if (i < n && code[i] === ">") {
        push(">", "punct");
        i += 1;
      }
      continue;
    }
    // Text content
    let text = "";
    while (i < n && code[i] !== "<") {
      text += code[i];
      i += 1;
    }
    push(text, "plain");
  }
  return tokens;
}

/** CSS/SCSS: selectors, properties, values, at-rules, hex colors. */
function tokenizeCss(code: string): Token[] {
  const tokens: Token[] = [];
  const n = code.length;
  let i = 0;
  const push = (text: string, type: TokenType) => {
    if (text) tokens.push({ text, type });
  };

  while (i < n) {
    const ch = code[i];
    if (code.startsWith("/*", i)) {
      const end = code.indexOf("*/", i + 2);
      const stop = end === -1 ? n : end + 2;
      push(code.slice(i, stop), "comment");
      i = stop;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const quote = ch;
      let v = ch;
      let j = i + 1;
      while (j < n) {
        if (code[j] === "\\") {
          v += code[j] + (code[j + 1] ?? "");
          j += 2;
          continue;
        }
        v += code[j];
        j += 1;
        if (code[j - 1] === quote) break;
      }
      push(v, "string");
      i = j;
      continue;
    }
    if (ch === "@") {
      let j = i + 1;
      let at = "@";
      while (j < n && /[A-Za-z-]/.test(code[j])) {
        at += code[j];
        j += 1;
      }
      push(at, "keyword");
      i = j;
      continue;
    }
    if (ch === "#" && /[0-9a-fA-F]/.test(code[i + 1] ?? "")) {
      let j = i + 1;
      let hex = "#";
      while (j < n && /[0-9a-fA-F]/.test(code[j])) {
        hex += code[j];
        j += 1;
      }
      push(hex, "number");
      i = j;
      continue;
    }
    if (DIGIT.test(ch)) {
      let j = i;
      let num = "";
      while (j < n && /[0-9.]/.test(code[j])) {
        num += code[j];
        j += 1;
      }
      while (j < n && /[a-zA-Z%]/.test(code[j])) {
        num += code[j];
        j += 1;
      }
      push(num, "number");
      i = j;
      continue;
    }
    if (IDENT_START.test(ch) || ch === "-") {
      let j = i;
      let id = "";
      while (j < n && /[A-Za-z0-9_-]/.test(code[j])) {
        id += code[j];
        j += 1;
      }
      let k = j;
      while (k < n && isSpace(code[k])) k += 1;
      push(id, code[k] === ":" ? "property" : "plain");
      i = j;
      continue;
    }
    if ("{}():;,".includes(ch)) {
      push(ch, "punct");
      i += 1;
      continue;
    }
    push(ch, "plain");
    i += 1;
  }
  return tokens;
}

/** Tokenize source code for the given canonical language id. */
export function tokenize(code: string, language: string): Token[] {
  if (!code) return [];
  switch (language) {
    case "json":
      return tokenizeJson(code);
    case "html":
      return tokenizeMarkup(code);
    case "css":
      return tokenizeCss(code);
    case "markdown":
    case "plaintext":
      return [{ text: code, type: "plain" }];
    default: {
      const cfg = GENERIC[language];
      if (!cfg) return [{ text: code, type: "plain" }];
      return tokenizeGeneric(code, cfg);
    }
  }
}

/**
 * Split a flat token stream into per-line token arrays on `"\n"`.
 * Preserves every leading space, tab, and empty line verbatim.
 */
export function splitTokensByLine(tokens: Token[]): Token[][] {
  const result: Token[][] = [[]];
  for (const token of tokens) {
    const parts = token.text.split("\n");
    for (let p = 0; p < parts.length; p++) {
      if (p > 0) result.push([]);
      if (parts[p]) result[result.length - 1].push({ text: parts[p], type: token.type });
    }
  }
  return result;
}