import test from "node:test";
import assert from "node:assert/strict";
import {
  buildImportDrafts,
  findExistingSubject,
  normalizeCode,
  parseSyllabus,
  syllabusOutlineText,
} from "../src/lib/syllabus/parse-syllabus.ts";

const SAMPLE = `Subject: Operating Systems
Subject Code: CS 301
Semester: 4

Unit 1: Introduction to Operating Systems
1.1 What is an Operating System?
1.1.1 Types of operating systems
- Batch systems
1.2 OS Structure

Unit 2: Process Management
2.1 Processes
2.1.1 Process states
2.2 CPU Scheduling

Subject: Discrete Mathematics
Subject Code: MATH 204
Semester: 3

Unit I: Set Theory
1. Sets
2. Relations and Functions

Unit II: Graph Theory
1. Graphs
2. Trees`;

test("parses multiple subjects with codes and semesters", () => {
  const subjects = parseSyllabus(SAMPLE);
  assert.equal(subjects.length, 2);
  assert.equal(subjects[0].title, "Operating Systems");
  assert.equal(subjects[0].code, "CS 301");
  assert.equal(subjects[0].semester, "4");
  assert.equal(subjects[1].title, "Discrete Mathematics");
  assert.equal(subjects[1].code, "MATH 204");
  assert.equal(subjects[1].semester, "3");
});

test("parses units, topics and subtopics", () => {
  const [os] = parseSyllabus(SAMPLE);
  assert.equal(os.units.length, 2);
  assert.equal(os.units[0].title, "Introduction to Operating Systems");
  const firstTopic = os.units[0].topics[0];
  assert.equal(firstTopic.title, "What is an Operating System?");
  assert.equal(firstTopic.subtopics[0].title, "Types of operating systems");
  assert.ok(os.units[1].topics.some((topic) => topic.title === "Processes"));
});

test("parses roman-numeral units from a second subject", () => {
  const subjects = parseSyllabus(SAMPLE);
  const math = subjects[1];
  assert.equal(math.units.length, 2);
  assert.equal(math.units[0].title, "Set Theory");
  assert.equal(math.units[1].title, "Graph Theory");
  assert.ok(math.units[0].topics.some((topic) => topic.title === "Sets"));
});

test("falls back to a single subject named after the file when no header exists", () => {
  const subjects = parseSyllabus(
    "Unit 1: Algebra\n1. Linear equations\n2. Quadratic equations\n\nUnit 2: Geometry\n1. Triangles",
    "MATH101 Syllabus"
  );
  assert.equal(subjects.length, 1);
  assert.equal(subjects[0].title, "MATH101 Syllabus");
  assert.equal(subjects[0].units.length, 2);
});

test("keeps plain prose as one reviewable subject", () => {
  const subjects = parseSyllabus("This course introduces data structures and algorithms.", "DS");
  assert.equal(subjects.length, 1);
  assert.equal(subjects[0].title, "DS");
  assert.match(subjects[0].description ?? "", /data structures/);
});

test("normalizes codes so spacing does not create duplicates", () => {
  assert.equal(normalizeCode("CS 301"), "cs301");
  const match = findExistingSubject(
    { code: "CS 301", title: "Operating Systems" },
    [{ id: "sub-1", code: "CS301", title: "Operating Systems" }]
  );
  assert.equal(match?.id, "sub-1");
});

test("matches by title when codes are absent", () => {
  const match = findExistingSubject(
    { title: "Discrete Mathematics" },
    [{ id: "sub-2", title: "discrete mathematics" }]
  );
  assert.equal(match?.id, "sub-2");
});

test("buildImportDrafts marks existing subjects as updates", () => {
  const drafts = buildImportDrafts(parseSyllabus(SAMPLE), [
    { id: "sub-os", code: "CS301", title: "Operating Systems" },
  ]);
  assert.equal(drafts.length, 2);
  assert.equal(drafts[0].action, "update");
  assert.equal(drafts[0].existingSubjectId, "sub-os");
  assert.equal(drafts[1].action, "create");
  assert.equal(drafts[1].existingSubjectId, undefined);
  assert.equal(drafts[0].selected, true);
});

test("outline text includes subjects, units, topics and subtopics", () => {
  const [os] = parseSyllabus(SAMPLE);
  const outline = syllabusOutlineText(os);
  assert.match(outline, /Operating Systems \(CS 301\)/);
  assert.match(outline, /Introduction to Operating Systems/);
  assert.match(outline, /What is an Operating System\?/);
  assert.match(outline, /Types of operating systems/);
});
