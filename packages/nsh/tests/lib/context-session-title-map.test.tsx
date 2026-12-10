import { expect, test } from "nsh/test";
import {
  areTitleMapsEqual,
  buildSessionTitleMap,
  EMPTY_SESSION_TITLE_MAP,
  getSessionIDFromDedupeKey,
} from "../../src/lib/context-session-title-map";
import fixture from "./context-session-title-map.react.fixture.json";

type Entries = [string, string][];
type FixtureCase =
  | { operation: "buildSessionTitleMap"; input: Parameters<typeof buildSessionTitleMap>; expected: Entries }
  | { operation: "areTitleMapsEqual"; input: [Entries, Entries]; expected: boolean }
  | { operation: "getSessionIDFromDedupeKey"; input: [string | null]; expected: string | null };

// SAFETY: the frozen React fixture uses the tagged operation and its matching argument tuple for every row.
const cases = fixture as FixtureCase[];

for (const [index, row] of cases.entries()) {
  test(`${row.operation} matches React fixture case ${index + 1}`, () => {
    switch (row.operation) {
      case "buildSessionTitleMap": {
        const titles = buildSessionTitleMap(...row.input);
        expect(Array.from(titles.entries())).toEqual(row.expected);
        if (row.expected.length === 0) expect(titles).toBe(EMPTY_SESSION_TITLE_MAP);
        return;
      }
      case "areTitleMapsEqual": {
        const [left, right] = row.input;
        expect(areTitleMapsEqual(new Map(left), new Map(right))).toBe(row.expected);
        return;
      }
      case "getSessionIDFromDedupeKey":
        expect(getSessionIDFromDedupeKey(row.input[0] ?? undefined)).toBe(row.expected);
        return;
      default:
        throw new Error(`Unknown fixture operation in case ${index + 1}`);
    }
  });
}
