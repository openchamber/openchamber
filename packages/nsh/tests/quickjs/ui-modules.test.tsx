import { expect, test } from "nsh/test";
import { cases, markdownCost } from "./ui-modules.cases";
import expected from "./ui-modules.expected.json";

test("pure packages/ui modules give in QuickJS what they give in Bun", () => {
  expect(JSON.parse(JSON.stringify(cases()))).toEqual(expected);
});

test("markdownToPlainText over a 4000-character reply, 200 times", () => {
  const ms = markdownCost(200);
  console.log(`quickjs markdownToPlainText x200: ${ms} ms`);
  expect(ms).toBeGreaterThan(-1);
});
