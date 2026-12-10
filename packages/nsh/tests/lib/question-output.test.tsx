import { expect, test } from "nsh/test";

import { askedQuestions, parseQuestionList } from "../../src/lib/question-input";
import { parseQuestionOutput, questionAnswersForCall } from "../../src/lib/question-output";
import fixture from "./question-output.react.fixture.json";

type QuestionsRow = { input?: unknown; expected: unknown };
type QuestionListRow = { value?: unknown; result: unknown };
type CallRow = { metadata?: unknown; input?: unknown; output: string; label: string; expected: unknown };
type ParsedRow = { output: string; expected: unknown };

const questionsRows: QuestionsRow[] = fixture.questions;
const questionListRows: QuestionListRow[] = fixture.questionLists;
const callRows: CallRow[] = fixture.calls;
const parsedRows: ParsedRow[] = fixture.parsed;

const valuesJsonDrops: unknown[] = [undefined, () => [], Symbol("questions")];

function json(value: unknown): string {
  return JSON.stringify(value) ?? "undefined";
}

test("the frozen React oracle has 44 cases", () => {
  expect(questionsRows.length + questionListRows.length + callRows.length + parsedRows.length).toBe(44);
});

questionsRows.forEach((row, index) => {
  test(`asked questions ${index} match React for ${"input" in row ? json(row.input) : "a missing input"}`, () => {
    expect(json(askedQuestions(row.input))).toBe(json(row.expected));
  });
});

questionListRows.forEach((row, index) => {
  if ("value" in row) {
    test(`question list ${index} matches React for ${json(row.value)}`, () => {
      expect(json(parseQuestionList(row.value))).toBe(json(row.result));
    });
    return;
  }
  test(`question list ${index} matches React for a value JSON cannot carry`, () => {
    for (const value of valuesJsonDrops) expect(json(parseQuestionList(value))).toBe(json(row.result));
  });
});

callRows.forEach((row, index) => {
  test(`call answers ${index} match React with ${"metadata" in row ? "metadata" : "no metadata"}`, () => {
    expect(json(questionAnswersForCall(row.metadata, row.input, row.output, row.label))).toBe(json(row.expected));
  });
});

parsedRows.forEach((row, index) => {
  test(`reply text ${index} parses as React does: ${json(row.output)}`, () => {
    expect(json(parseQuestionOutput(row.output))).toBe(json(row.expected));
  });
});

test("an asked question keeps no header key when the header is missing or malformed", () => {
  const questions = askedQuestions({ questions: [{ question: "a" }, { question: "b", header: 1 }, { question: "c", header: "" }] });
  expect(questions.map((question) => "header" in question)).toEqual([false, false, true]);
});
