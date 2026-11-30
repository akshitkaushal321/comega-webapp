import test from "node:test";
import assert from "node:assert/strict";
import {
  addDays,
  daysBetween,
  generatePlan,
  minutesForDay,
  tasksForDay,
  type TopicScore,
} from "../src/lib/planner.ts";
import type { Exam, PlanTask } from "../src/types/planner.ts";

const exam = (date: string, dailyMinutes = 60): Exam => ({
  id: "exam-bio",
  subjectId: "bio",
  title: "Biology final",
  date,
  dailyMinutes,
  createdAt: "2026-01-01T00:00:00.000Z",
});

const topics: TopicScore[] = [
  { topic: "Genetics", score: 90 },
  { topic: "Cell structure", score: 20 },
  { topic: "Photosynthesis", score: 55 },
  { topic: "Evolution", score: 0 },
];

test("past or today's exam produces no new tasks but keeps completed ones", () => {
  const done: PlanTask = {
    id: "task-old", examId: "exam-bio", date: "2026-01-01", type: "study",
    topic: "Genetics", minutes: 30, done: true,
  };
  const result = generatePlan({ exam: exam("2026-01-01"), topics, hasFlashcards: false, today: "2026-01-01", preserveCompleted: [done] });
  assert.equal(result.length, 1);
  assert.equal(result[0].id, "task-old");
  assert.equal(result[0].done, true);
});

test("weakest topics are scheduled first", () => {
  const today = "2026-03-01";
  const result = generatePlan({ exam: exam(addDays(today, 6)), topics, hasFlashcards: false, today });
  const first = tasksForDay(result, today);
  assert.equal(first[0].topic, "Evolution");
  assert.equal(first[0].type, "study");
  const second = tasksForDay(result, addDays(today, 1));
  assert.equal(second[0].topic, "Cell structure");
});

test("no day exceeds the daily minute cap", () => {
  const today = "2026-03-01";
  const result = generatePlan({ exam: exam(addDays(today, 9), 45), topics, hasFlashcards: true, today });
  const days = new Set(result.map((t) => t.date));
  for (const day of days) {
    assert.ok(minutesForDay(result, day) <= 45, `${day} exceeded cap`);
  }
});

test("last two days are revision only with a mock test on the final day", () => {
  const today = "2026-03-01";
  const examDay = addDays(today, 8);
  const result = generatePlan({ exam: exam(examDay), topics, hasFlashcards: true, today });
  const penultimate = tasksForDay(result, addDays(examDay, -2));
  const final = tasksForDay(result, addDays(examDay, -1));
  assert.ok(penultimate.length > 0 && penultimate.every((t) => t.type === "revision"));
  assert.ok(final.every((t) => t.type === "revision" || t.type === "quiz"));
  assert.ok(final.some((t) => t.type === "quiz" && t.topic === "Mock Test"));
});

test("fewer days than topics prioritises the weakest topics and preserves completed work", () => {
  const today = "2026-03-01";
  const lastDay = addDays(today, 4);
  const completed: PlanTask = {
    id: "keep-me", examId: "exam-bio", date: today, type: "flashcards",
    topic: "Evolution", minutes: 20, done: true,
  };
  const result = generatePlan({
    exam: exam(lastDay), topics, hasFlashcards: true, today, preserveCompleted: [completed],
  });
  const studyTopics = result.filter((t) => t.type === "study").map((t) => t.topic);
  assert.ok(studyTopics.includes("Evolution"));
  assert.ok(studyTopics.includes("Cell structure"));
  assert.ok(!studyTopics.includes("Genetics"), "strongest topic should be skipped");
  assert.ok(result.some((t) => t.id === "keep-me" && t.done), "completed task should survive regeneration");
  assert.equal(daysBetween(today, lastDay), 4);
});
