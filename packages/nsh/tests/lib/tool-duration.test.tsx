import { expect, test } from "nsh/test";

import { formatDuration } from "../../src/lib/tool-duration";
import fixture from "./tool-duration.react.fixture.json";

type DurationArguments = [start: number, end: number | undefined, now: number];

function durationArguments(input: Array<number | null>): DurationArguments {
  const [start, end, now] = input;
  if (typeof start !== "number" || typeof now !== "number" || (end !== null && typeof end !== "number")) {
    throw new Error(`Unknown tool-duration fixture input: ${JSON.stringify(input)}`);
  }
  return [start, end ?? undefined, now];
}

for (const row of fixture) {
  test(`formatDuration matches React for ${JSON.stringify(row.input)}`, () => {
    const [start, end, now] = durationArguments(row.input);
    expect(formatDuration(start, end, now)).toBe(row.expected);
  });
}

test("a running tool counts whole seconds under a minute", () => {
  expect(formatDuration(0, undefined, 42_900)).toBe("42s");
});

test("a finished tool keeps a tenth of a second under a minute", () => {
  expect(formatDuration(0, 1_234, 80_000)).toBe("1.2s");
});

test("a long run reads in minutes, then hours", () => {
  expect(formatDuration(0, undefined, 1_521_000)).toBe("25m 21s");
  expect(formatDuration(0, 1_521_400, 80_000)).toBe("25m 21s");
  expect(formatDuration(0, undefined, 4_000_000)).toBe("1h 6m");
});
