import { expect, test } from "nsh/test";

import { holdsTranscriptPrompts } from "../../src/app/composer/transcript-prompts";

const message = (id: string, role: string) => ({ id, role });
const newestFirst = (...messages: ReturnType<typeof message>[]) => [...messages].reverse().map((info) => ({ info }));

const first = message("m1", "user");
const answer = message("m2", "assistant");
const command = message("m3", "shell");
const last = message("m4", "user");

test("a page holds the transcript's prompts when both show the same ones since the transcript's first message", () => {
  expect(holdsTranscriptPrompts(newestFirst(first, answer, command, last), [first, answer, command, last])).toBe(true);
  expect(holdsTranscriptPrompts(newestFirst(first, message("m1b", "synthetic"), answer, command, last), [answer, command, last])).toBe(true);
});

test("a page read before a prompt or command came, or before one was taken back, does not hold them", () => {
  expect(holdsTranscriptPrompts(newestFirst(first, answer, command), [first, answer, command, last])).toBe(false);
  expect(holdsTranscriptPrompts(newestFirst(first, answer, last), [first, answer, command, last])).toBe(false);
  expect(holdsTranscriptPrompts(newestFirst(first, answer, command, last), [first, answer])).toBe(false);
});

test("a page shorter than the transcript holds its prompts when both show the same ones since the page's first message", () => {
  expect(holdsTranscriptPrompts(newestFirst(answer, command, last), [first, answer, command, last])).toBe(true);
  expect(holdsTranscriptPrompts(newestFirst(answer, command), [first, answer, command, last])).toBe(false);
});

test("a page that failed, or that shares no message with the transcript, does not hold its prompts", () => {
  expect(holdsTranscriptPrompts([], [first])).toBe(false);
  expect(holdsTranscriptPrompts(newestFirst(first), [])).toBe(false);
  expect(holdsTranscriptPrompts(newestFirst(last), [first, command])).toBe(false);
  expect(holdsTranscriptPrompts([], [])).toBe(true);
});
