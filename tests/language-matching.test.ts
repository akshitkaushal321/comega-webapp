import test from "node:test";
import assert from "node:assert/strict";
import {
  analyseQuestion,
  classifyRequestKind,
  detectLanguage,
  detectLanguageProfile,
  languageDirective,
  languageGuidance,
  resolveResponseLanguage,
} from "../src/lib/ai/nlp.ts";
import { createPersonalityAdaptationSystem } from "../src/lib/sism/personality.ts";
import type { SISMAnalysis } from "../src/types/sism.ts";

type Turn = { role: "user" | "assistant"; content: string };

const efforts = ["low", "medium", "high"] as const;

test("English input stays English", () => {
  for (const message of [
    "What is ATP?",
    "Explain the difference between mitosis and meiosis.",
    "Explain the concept of dharma in Indian philosophy.",
    "How does gradient descent work?",
  ]) {
    assert.equal(detectLanguage(message), "en", message);
  }
});

test("Devanagari Hindi is detected even with English technical terms", () => {
  assert.equal(detectLanguage("ऑपरेटिंग सिस्टम क्या है?"), "hi");
  assert.equal(
    detectLanguage("Photosynthesis क्या है और यह कैसे होता है?"),
    "hi"
  );
});

test("Roman Hindi is Hinglish, never English", () => {
  for (const message of [
    "Mujhe internet ethics ke notes de do",
    "Photosynthesis kya hai?",
    "Bhai thoda samjhao",
    "Gradient descent kya hai?",
    "Aur batao iske baare mein",
  ]) {
    assert.equal(detectLanguage(message), "hinglish", message);
  }
});

test("mixed-language sentences report the dominant language and mixing", () => {
  const mixed = detectLanguageProfile("Explain photosynthesis क्या है");
  assert.equal(mixed.language, "hinglish");
  assert.equal(mixed.mixed, true);

  const hindiDominant = detectLanguageProfile("Photosynthesis क्या है और यह कैसे होता है?");
  assert.equal(hindiDominant.language, "hi");
  assert.equal(hindiDominant.mixed, true);
});

test("explicit language requests override detection", () => {
  assert.equal(detectLanguage("Answer in Hindi: What is ATP?"), "hi");
  assert.equal(detectLanguage("Reply in English, please"), "en");
  assert.equal(detectLanguage("hindi mein bolo"), "hi");
  assert.equal(detectLanguage("explain in hinglish"), "hinglish");

  // A topic that merely mentions a language is not a switch request.
  assert.equal(detectLanguage("What is the difference between Hindi and English?"), "en");
});

test("short follow-ups inherit the language of the conversation", () => {
  const hindiHistory: Turn[] = [
    { role: "user", content: "प्रकाश संश्लेषण क्या है?" },
    { role: "assistant", content: "प्रकाश संश्लेषण पौधों की प्रक्रिया है..." },
  ];
  const hinglishHistory: Turn[] = [
    { role: "user", content: "Photosynthesis kya hai?" },
    { role: "assistant", content: "Photosynthesis ek process hai..." },
  ];

  assert.equal(resolveResponseLanguage("why?", hindiHistory).language, "hi");
  assert.equal(resolveResponseLanguage("aur?", hinglishHistory).language, "hinglish");
  assert.equal(resolveResponseLanguage("Why?", []).language, "en");
});

test("multi-turn switching follows the latest explicit request", () => {
  const history: Turn[] = [
    { role: "user", content: "Photosynthesis kya hai?" },
    { role: "assistant", content: "Photosynthesis ek process hai..." },
  ];

  assert.equal(
    analyseQuestion("why?", "", [], history, "medium").language,
    "hinglish"
  );
  const switched = analyseQuestion("Explain it in English", "", [], history, "medium");
  assert.equal(switched.language, "en");
  assert.equal(switched.languageExplicit, true);

  // After the switch, a short follow-up stays in the new language.
  const afterSwitch: Turn[] = [
    ...history,
    { role: "user", content: "Explain it in English" },
    { role: "assistant", content: "Photosynthesis is the process..." },
  ];
  assert.equal(
    analyseQuestion("why?", "", [], afterSwitch, "medium").language,
    "en"
  );
});

test("language resolution is identical across every effort", () => {
  const messages = [
    "What is ATP?",
    "प्रकाश संश्लेषण क्या है?",
    "Photosynthesis kya hai?",
  ];
  for (const message of messages) {
    const languages = efforts.map((effort) => analyseQuestion(message, "", [], [], effort).language);
    assert.equal(new Set(languages).size, 1, `${message}: ${languages.join(",")}`);
  }
});

test("language guidance enforces consistency, script and technical-term preservation", () => {
  const english = languageGuidance({ language: "en", tone: "neutral" });
  const hindi = languageGuidance({ language: "hi", tone: "neutral" });
  const hinglish = languageGuidance({ language: "hinglish", tone: "neutral" });

  for (const guidance of [english, hindi, hinglish]) {
    assert.match(guidance, /entire response/i);
    assert.match(guidance, /Do not switch language or script/i);
    assert.match(guidance, /technical terms/i);
  }
  assert.match(hindi, /Devanagari/);
  assert.match(hinglish, /Roman script/);
  assert.match(languageDirective("en", { json: true }), /JSON keys in English/i);
});

test("personality layer keeps the NLP language without changing it", () => {
  for (const [message, expected] of [
    ["What is ATP?", "English"],
    ["प्रकाश संश्लेषण क्या है?", "Devanagari Hindi"],
    ["Photosynthesis kya hai?", "Roman-script Hinglish"],
  ] as const) {
    const base = analyseQuestion(message, "", [], []);
    const analysis: SISMAnalysis = {
      ...base,
      script: base.language === "hi" ? "devanagari" : "latin",
      requestKind: classifyRequestKind(message, base),
      ambiguity: false,
      confidence: 0.8,
    };
    const style = createPersonalityAdaptationSystem().adapt({
      analysis,
      plan: { sections: ["direct_answer", "summary"], formatFlags: {}, depth: "balanced", maxOutputTokens: 1024 },
      preferences: {},
    });
    assert.equal(style.register, base.language);
    assert.match(style.restrictions.join(" "), new RegExp(`entire answer in ${expected}`));
  }
});
