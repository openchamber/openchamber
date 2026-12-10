import { expect, test } from "nsh/test";

import { askedQuestions, parseQuestionList, type JsonValue } from "../../src/lib/question-input";
import { parseQuestionOutput, questionAnswersForCall } from "../../src/lib/question-output";
import fixture from "./question-output.react.fixture.json";

type QuestionsRow = { input?: JsonValue; expected: JsonValue };
type QuestionListRow = { value?: JsonValue; result: JsonValue };
type CallRow = { metadata?: JsonValue; input?: JsonValue; output: string; label: string; expected: JsonValue };
type ParsedRow = { output: string; expected: JsonValue };

const questionsRows: QuestionsRow[] = fixture.questions;
const questionListRows: QuestionListRow[] = fixture.questionLists;
const callRows: CallRow[] = fixture.calls;
const parsedRows: ParsedRow[] = fixture.parsed;

test("the frozen React oracle has 44 cases", () => {
  expect(questionsRows.length + questionListRows.length + callRows.length + parsedRows.length).toBe(44);
});

questionsRows.forEach((row, index) => {
  test(`asked questions ${index} match React for ${"input" in row ? JSON.stringify(row.input) : "a missing input"}`, () => {
    expect(JSON.stringify(askedQuestions(row.input))).toBe(JSON.stringify(row.expected));
  });
});

const valuesJsonDrops = [undefined, () => [], Symbol("questions")];

questionListRows.forEach((row, index) => {
  if ("value" in row) {
    test(`question list ${index} matches React for ${JSON.stringify(row.value)}`, () => {
      expect(JSON.stringify(parseQuestionList(row.value))).toBe(JSON.stringify(row.result));
    });
    return;
  }
  test(`question list ${index} matches React for a value JSON cannot carry`, () => {
    for (const value of valuesJsonDrops) {
      expect(JSON.stringify(Reflect.apply(parseQuestionList, undefined, [value]))).toBe(JSON.stringify(row.result));
    }
  });
});

callRows.forEach((row, index) => {
  test(`call answers ${index} match React with ${"metadata" in row ? "metadata" : "no metadata"}`, () => {
    expect(JSON.stringify(questionAnswersForCall(row.metadata, row.input, row.output, row.label))).toBe(JSON.stringify(row.expected));
  });
});

parsedRows.forEach((row, index) => {
  test(`reply text ${index} parses as React does: ${JSON.stringify(row.output)}`, () => {
    expect(JSON.stringify(parseQuestionOutput(row.output))).toBe(JSON.stringify(row.expected));
  });
});

test("an asked question keeps a given header key, undefined when malformed, and omits a missing one", () => {
  const questions = askedQuestions({
    questions: [
      { question: "a" },
      { question: "b", header: 1 },
      { question: "d", header: "" },
    ],
  });
  expect(questions.map((question) => Object.prototype.hasOwnProperty.call(question, "header"))).toEqual([false, true, true]);
  expect(questions.map((question) => question.header)).toEqual([undefined, undefined, ""]);
  const [explicit] = Reflect.apply(askedQuestions, undefined, [{ questions: [{ question: "c", header: undefined }] }]);
  expect(Object.prototype.hasOwnProperty.call(explicit, "header")).toBe(true);
  expect(explicit.header).toBe(undefined);
});

test("recorded answers with holes fall back to the reply text", () => {
  const output = "User has answered your questions: \"Q\"=\"Yes\". You can now continue with the user's answers in mind.";
  const input = { questions: [{ question: "Q" }] };
  for (const answers of [new Array<JsonValue>(1), [new Array<JsonValue>(1)]]) {
    expect(JSON.stringify(questionAnswersForCall({ answers }, input, output, "Unanswered")))
      .toBe(JSON.stringify([{ question: "Q", answer: "Yes" }]));
  }
});

test("one question object follows Zod's plain record rules", () => {
  const inherited = { __proto__: {}, question: "Q" };
  expect(JSON.stringify(parseQuestionList(inherited))).toBe(JSON.stringify({ success: true, data: [{ question: "Q" }] }));
  expect(JSON.stringify(askedQuestions({ questions: inherited }))).toBe(JSON.stringify([{ question: "Q", options: [] }]));
  expect(Reflect.apply(parseQuestionList, undefined, [{ question: "Q", constructor: Date }]).success).toBe(false);
  expect(parseQuestionList({ question: "Q", [Symbol("key")]: 1 }).success).toBe(false);
  const hidden = { question: "Q" };
  Object.defineProperty(hidden, Symbol("key"), { value: 1, enumerable: false });
  expect(parseQuestionList(hidden).success).toBe(true);
  expect(JSON.stringify(parseQuestionList({ __proto__: null, question: "Q" })))
    .toBe(JSON.stringify({ success: true, data: [{ question: "Q" }] }));
  expect(JSON.stringify(parseQuestionList({ toString: null, valueOf: null })))
    .toBe(JSON.stringify({ success: true, data: [{ toString: null, valueOf: null }] }));
  expect(JSON.stringify(askedQuestions({ questions: [{ question: { toString: null, valueOf: null }, options: [{ label: { __proto__: null } }] }] })))
    .toBe(JSON.stringify([{ question: "", options: [] }]));
});

test("questions sent as JSON text with a non-finite number are rejected, a direct list is not", () => {
  expect(JSON.stringify(askedQuestions({ questions: "[{\"question\":\"Q\",\"extra\":1e400}]" }))).toBe("[]");
  expect(parseQuestionList("1e400").success).toBe(false);
  expect(JSON.stringify(askedQuestions({ questions: [{ question: "Q", extra: Number.POSITIVE_INFINITY }] })))
    .toBe(JSON.stringify([{ question: "Q", options: [] }]));
});
