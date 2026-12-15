/**
 * Query normalization for conversational intelligence.
 *
 * Corrects obvious typos, missing characters and informal typing so intent
 * detection and retrieval operate on the intended meaning rather than the
 * literal spelling. The original user message is never modified and is always
 * preserved for display; only `normalizedQuery` is used downstream.
 *
 * Safety rules (never break):
 * - Proper nouns, acronyms and technical terms are never "corrected".
 * - Intentional slang and names are left alone.
 * - Corrections are only applied when the edit distance is small (1-2) and the
 *   corrected form is a known common word.
 * - Hinglish/Roman-Hindi forms are normalized to a canonical spelling that the
 *   existing Hindi stopword/keyphrase lists already recognize.
 */

const ALPHANUM = /^[a-z0-9]+$/;

/** Common English study/conversation vocabulary. Small and intentional. */
const COMMON_WORDS = new Set([
  "the","and","for","with","this","that","these","those","from","have","has","had",
  "was","were","been","being","what","why","how","when","where","which","who","whose",
  "explain","define","describe","compare","difference","differences","versus","vs",
  "solve","calculate","compute","derive","derivation","formula","equation","steps",
  "process","reasons","causes","types","advantages","disadvantages","meaning",
  "example","examples","list","discuss","evaluate","analyse","analyze","analysis",
  "summary","summarize","elaborate","detail","details","in detail","more detail",
  "tell me","show me","give me","write","code","program","algorithm","walk me",
  "through","implement","how to","how do","how does","does","is","are","am","be",
  "can","could","would","should","may","might","will","shall","must","need",
  "not","no","never","without","only","just","also","then","so","but","or","if",
  "because","since","until","while","during","before","after","about","into","onto",
  "upon","against","between","among","within","without","above","below","under",
  "over","near","by","at","in","on","to","of","a","an","as","it","its","their",
  "their","they","them","you","your","yours","we","our","ours","i","me","my","mine",
  "he","she","him","her","his","its","this","that","here","there","now","today",
  "tomorrow","yesterday","recent","latest","current","new","old","first","second",
  "third","last","next","previous","one","two","three","four","five","many","much",
  "few","several","some","any","all","both","each","every","either","neither",
  "another","other","others","same","such","own","very","quite","rather","too",
  "enough","well","really","actually","probably","possibly","certainly","maybe",
  "please","thanks","thank","hello","hi","hey","hiya","bye","goodbye","ok","okay",
  "yes","yeah","no","nope","sure","certainly","absolutely","indeed","exactly",
  "correct","right","wrong","incorrect","mistake","error","fix","fixe","fixed",
  "short","shorter","brief","briefly","long","longer","simple","simpler","simply",
  "easy","easier","hard","harder","difficult","clear","unclear","confus","confused",
  "understand","understood","understanding","learn","learning","study","studies",
  "studying","revise","revision","exam","exams","quiz","quizzes","test","tests",
  "practice","practise","homework","assignment","project","projects","lesson",
  "lessons","chapter","chapters","topic","topics","subject","subjects","course",
  "courses","class","classes","lecture","lectures","teacher","teachers","professor",
  "professors","student","students","school","college","university","academy",
  "education","academic","science","math","mathematics","physics","chemistry",
  "biology","history","geography","literature","english","hindi","language",
  "computer","computers","software","hardware","internet","website","web",
  "app","apps","application","applications","data","file","files","document",
  "documents","page","pages","chapter","note","notes","image","video","audio",
]);

/** Roman-Hindi (Hinglish) variants -> canonical ROMAN spelling.
 *  Values stay in Roman script so intent/follow-up regex patterns keep matching.
 *  Devanagari terms are extracted separately by tokenizeTerms in keyphrase extraction.
 */
const HINGLISH_CANON = new Map<string,string>([
  ["kya","kya"],["kaise","kaise"],["kyun","kyun"],["kyu","kyun"],["kyon","kyun"],["kisliye","kisliye"],
  ["matlab","matlab"],["batao","batao"],["bataa","batao"],["bata","bata"],["samjhao","samjhao"],["samjha","samjha"],
  ["samajh","samajh"],["chahiye","chahiye"],["karna","karna"],["karo","karo"],["karti","karti"],
  ["karta","karta"],["karte","karte"],["hota","hota"],["hoti","hoti"],["hote","hote"],
  ["hain","hain"],["hai","hai"],["nahi","nahi"],["nahin","nahi"],["mein","mein"],
  ["mujhe","mujhe"],["aapko","aapko"],["tumhe","tumhe"],["aap","aap"],["tum","tum"],
  ["bhai","bhai"],["yaar","yaar"],["accha","accha"],["achha","accha"],["theek","theek"],
  ["thik","theek"],["chalo","chalo"],["abhi","abhi"],["phir","phir"],["aur","aur"],
  ["iska","iska"],["iski","iski"],["iske","iske"],["uska","uska"],["uski","uski"],
  ["isliye","isliye"],["yehi","yehi"],["wahi","wahi"],["sabse","sabse"],["kuch","kuch"],
  ["padhai","padhai"],["jaise","jaise"],["jaisa","jaisa"],["wala","wala"],["wali","wali"],
  ["wale","wale"],["mera","mera"],["meri","meri"],["humara","humara"],["hamara","hamara"],
  ["apna","apna"],["apni","apni"],["raha","raha"],["rahi","rahi"],["rahe","rahe"],
  ["tha","tha"],["thi","thi"],["dedo","dedo"],["dena","dena"],["bolo","bolo"],["bol","bol"],
  ["suno","suno"],["dekho","dekho"],["kaun","kaun"],["kab","kab"],["kahan","kahan"],
  ["kitna","kitna"],["kaafi","kaafi"],["bahut","bahut"],["bohot","bahut"],["sirf","sirf"],
  ["sab","sab"],["ek","ek"],["ko","ko"],["se","se"],["par","par"],["ka","ka"],["ki","ki"],
  ["ke","ke"],["aur","aur"],["kya","kya"],["haan","haan"],["theek","theek"],["hmm","hmm"],
  ["oh","oh"],["wow","wow"],["really","really"],["sach","sach"],["wah","wah"],
  ["aisa","aisa"],["aisi","aisi"],["baat","baat"],["iska","iska"],["iski","iski"],
  ["isliye","isliye"],["ye","ye"],["wo","wo"],["wahi","wahi"],["yehi","yehi"],
  ["pichhle","pichhle"],["what about","what about"],["how about","how about"],
]);

/** Common student typos -> canonical (English). Small, high-confidence list only. */
const TYPO_MAP = new Map<string,string>([
  ["recieve","receive"],["occured","occurred"],["definately","definitely"],
  ["seperate","separate"],["occurence","occurrence"],["accomodate","accommodate"],
  ["embarass","embarrass"],["harrass","harass"],["occured","occurred"],
  ["hio","hi"],["helo","hello"],["hlo","hello"],["hw","how"],["hllo","hello"],["halo","hello"],["helllo","hello"],
  ["ths","this"],["thsi","this"],["wha","what"],["whta","what"],["wat","what"],
  ["exlain","explain"],["explaion","explain"],["explian","explain"],
  ["defin","define"],["desribe","describe"],["comapre","compare"],
  ["differnce","difference"],["proces","process"],["procdure","procedure"],
  ["calcuate","calculate"],["calcluate","calculate"],["formual","formula"],
  ["equasion","equation"],["deriv","derive"],["derivtion","derivation"],
  ["analaysis","analysis"],["analyis","analysis"],["summery","summary"],
  ["summarise","summarize"],["elaborat","elaborate"],["inportant","important"],
  ["impotant","important"],["necesary","necessary"],["neccesary","necessary"],
  ["occassion","occasion"],["referance","reference"],["refernce","reference"],
  ["begining","beginning"],["beleive","believe"],["recieve","receive"],
  ["until","until"],["untill","until"],["occured","occurred"],["happend","happened"],
  ["happend","happened"],["happend","happened"],
]);

/** Single-character transposition / deletion candidates for very short inputs. */
function oneEditCandidates(word: string): string[] {
  const cands: string[] = [];
  const letters = "abcdefghijklmnopqrstuvwxyz";
  const split = [];
  for (let i = 0; i <= word.length; i++) split.push([word.slice(0,i), word.slice(i)]);
  // deletions
  for (const [L,R] of split) if (R) cands.push(L + R.slice(1));
  // transpositions
  for (const [L,R] of split) if (R.length > 1) cands.push(L + R[1] + R[0] + R.slice(2));
  // replacements
  for (const [L,R] of split) if (R) for (const ch of letters) cands.push(L + ch + R.slice(1));
  // insertions
  for (const [L,R] of split) for (const ch of letters) cands.push(L + ch + R);
  return cands;
}

function isTechnicalOrProper(token: string): boolean {
  // All-caps acronyms (CPU, GPU, ATP, DNA, NASA)
  if (/^[A-Z]{2,}$/.test(token)) return true;
  // Contains digits or symbols (H2O, C++ , x1, v2.0)
  if (/[0-9\-\+\*\/\(\)\[\]\{\}=<>]/.test(token)) return true;
  // Capitalized mid-sentence proper noun (not sentence-start)
  if (/^[A-Z][a-z]+$/.test(token)) return true;
  // Hyphenated technical terms
  if (/-/.test(token) && token.length > 2) return true;
  return false;
}

function isCommonOrKnown(token: string): boolean {
  // English common words are never touched. Hinglish variants are intentionally
  // NOT included here — they must reach the HINGLISH_CANON block below so they
  // can be canonicalised to Devanagari spellings.
  return COMMON_WORDS.has(token);
}

/**
 * Normalize a user message for intent/retrieval.
 * Returns { normalized, changed, normalizedTokens }.
 * The original `message` must be preserved by callers for display.
 */
export function normalizeQuery(message: string): { normalized: string; changed: boolean; normalizedTokens: Map<string,string> } {
  const tokens = message.split(/\s+/);
  const normalizedTokens = new Map<string,string>();
  let changed = false;
  const out: string[] = [];

  for (const token of tokens) {
    const clean = token.replace(/[^a-zA-Z0-9'$’-]/g, "");
    const lower = clean.toLowerCase();
    if (!clean || !ALPHANUM.test(lower.replace(/'/g,""))) {
      out.push(token);
      continue;
    }

    // Never touch technical terms, acronyms, proper nouns, or known words.
    if (isTechnicalOrProper(clean) || isCommonOrKnown(lower)) {
      out.push(token);
      continue;
    }

    // Direct typo map hit.
    if (TYPO_MAP.has(lower)) {
      const canon = TYPO_MAP.get(lower)!;
      normalizedTokens.set(lower, canon);
      out.push(token.replace(clean, canon));
      changed = true;
      continue;
    }

    // Hinglish canonicalization (keeps Roman script, maps variants to common spelling).
    if (HINGLISH_CANON.has(lower)) {
      const canon = HINGLISH_CANON.get(lower)!;
      // Only apply if it's an actual variant (not an identity mapping) and not an English word.
      if (canon !== lower && !COMMON_WORDS.has(lower)) {
        normalizedTokens.set(lower, canon);
        out.push(token.replace(clean, canon));
        changed = true;
        continue;
      }
    }

    // One-edit-distance correction against known vocabulary (short words only,
    // high confidence: exact one-edit match to a single common word).
    // One-edit-distance correction against the ENGLISH vocabulary only.
    // Hinglish/Hindi canonicalisation must never result from fuzzy matching —
    // that would corrupt casual English (e.g. "haha" -> "raha").
    if (lower.length >= 4 && lower.length <= 12) {
      const matches = oneEditCandidates(lower).filter((c) => COMMON_WORDS.has(c));
      if (matches.length === 1) {
        const canon = matches[0];
        normalizedTokens.set(lower, canon);
        out.push(token.replace(clean, canon));
        changed = true;
        continue;
      }
    }

    out.push(token);
  }

  return { normalized: out.join(" "), changed, normalizedTokens };
}

export interface NormalizationResult {
  normalized: string;
  changed: boolean;
  normalizedTokens: Map<string,string>;
}

export { normalizeQuery as normalize };
