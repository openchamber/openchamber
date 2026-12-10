import { expect, test } from "nsh/test";

import { formatFileSize } from "../../src/lib/file-size";
import fixture from "./file-size.react.fixture.json";

function decodeInput(input: number | string): number | undefined {
  switch (input) {
    case "undefined": return undefined;
    case "NaN": return Number.NaN;
    case "Infinity": return Number.POSITIVE_INFINITY;
    case "-Infinity": return Number.NEGATIVE_INFINITY;
  }

  const bytes = Number(input);
  if (bytes === input) return bytes;
  throw new Error(`Unknown file-size fixture input: ${input}`);
}

for (const row of fixture) {
  test(`formatFileSize matches React for ${row.number}`, () => {
    expect(formatFileSize(decodeInput(row.input))).toBe(row.expected);
  });
}
