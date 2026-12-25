import { expectReactBox } from "../helpers/react-box";
import { expect, test } from "nsh/test";
import { openUnit, probeCount } from "../helpers/open-unit";
import idleLight from "../../units/file-search/react.light.layout.json";
import idleDark from "../../units/file-search/react.dark.layout.json";
import resultsLight from "../../units/file-search-results/react.light.layout.json";
import resultsDark from "../../units/file-search-results/react.dark.layout.json";
import busyLight from "../../units/file-search-busy/react.light.layout.json";
import busyDark from "../../units/file-search-busy/react.dark.layout.json";

const field = "label:Search in files...";
const first = "label:src/a.ts:3 needle = true;";

async function openSearch() {
  const app = await openUnit("file-search", { clock: {} });
  const clock = app.clock;
  if (!clock) throw new Error("Expected manual clock");
  return { app, clock };
}

test("keeps previous hits while typing and resets on closing", async () => {
  const { app, clock } = await openSearch();
  await app.type(field, "needle");
  expect(app.count("label:Searching...")).toBe(1);
  await clock.runFor(260);
  expect(app.count(first)).toBe(1);
  await app.type(field, "2");
  expect(app.count("label:Searching...")).toBe(1);
  expect(app.count(first)).toBe(1);
  await clock.runFor(260);
  expect(app.count(first)).toBe(0);
  expect(app.texts()).toContain("No matches.");
  await app.keyboard.press("escape");
  expect(app.count("id:search-popup")).toBe(0);
  await app.keyboard.press("mod+o");
  expect(app.value(field)).toBe("");
  expect(app.count(first)).toBe(0);
  await app.type(field, "needle3");
  expect(app.count(first)).toBe(0);
  await clock.runFor(260);
  expect(probeCount(app, "search:/repo:needle3")).toBe(1);
});

test("drops hits and cancels a pending open when the directory changes", async () => {
  const { app, clock } = await openSearch();
  await app.type(field, "needle");
  await clock.runFor(260);
  await app.press(first);
  expect(probeCount(app, "opening:/repo/src/a.ts:3")).toBe(1);
  await app.keyboard.press("mod+d");
  expect(app.count(first)).toBe(0);
  expect(app.count("label:Searching...")).toBe(1);
  await clock.runFor(260);
  expect(probeCount(app, "opened:/repo/src/a.ts:3")).toBe(0);
  expect(probeCount(app, "search:/other:needle")).toBe(1);
  await app.press(first);
  await clock.runFor(110);
  expect(probeCount(app, "opened:/other/src/a.ts:3")).toBe(1);
  expect(app.count("id:search-popup")).toBe(0);
});

test("arrow keys select a match and Enter opens it", async () => {
  const { app, clock } = await openSearch();
  await app.type(field, "needle");
  await clock.runFor(260);
  await app.keyboard.press("down");
  await app.keyboard.press("enter");
  await clock.runFor(110);
  expect(probeCount(app, "opened:/repo/src/a.ts:7")).toBe(1);
});

test("toggles update their pressed state and the search flags", async () => {
  const { app, clock } = await openSearch();
  await app.type(field, "needle");
  for (const id of ["search-regex", "search-hidden", "search-ignored"]) {
    await app.press(`id:${id}`);
    expect(app.accessibility(`id:${id}`)?.pressed).toBe("true");
  }
  await clock.runFor(260);
  expect(JSON.parse(app.storage()["search-options"]!)).toMatchObject({ regex: true, includeHidden: true, respectGitignore: false });
});

test("a toggle searches again at once, without the wait after typing", async () => {
  const { app, clock } = await openSearch();
  await app.type(field, "needle");
  await clock.runFor(260);
  expect(probeCount(app, "search:/repo:needle")).toBe(1);
  await app.press("id:search-regex");
  await clock.runFor(1);
  expect(probeCount(app, "search:/repo:needle")).toBe(2);
});

test("the same query typed again after clearing waits for the end of typing", async () => {
  const { app, clock } = await openSearch();
  await app.type(field, "needle");
  await clock.runFor(260);
  await app.clear(field);
  await clock.runFor(260);
  await app.type(field, "needle");
  await clock.runFor(1);
  expect(probeCount(app, "search:/repo:needle")).toBe(1);
  await clock.runFor(260);
  expect(probeCount(app, "search:/repo:needle")).toBe(2);
});

test("a search cut off at its limit says so after the last hit, and the note cannot be opened", async () => {
  const { app, clock } = await openSearch();
  await app.type(field, "many");
  await clock.runFor(260);
  expect(app.texts()).toContain("Showing the first 3 matches.");
  await app.keyboard.press("up");
  await app.keyboard.press("enter");
  await clock.runFor(110);
  expect(probeCount(app, "opened:/repo/b.ts:12")).toBe(1);
});

for (const [unit, scheme, reference] of [
  ["file-search", "light", idleLight],
  ["file-search", "dark", idleDark],
  ["file-search-results", "light", resultsLight],
  ["file-search-results", "dark", resultsDark],
  ["file-search-busy", "light", busyLight],
  ["file-search-busy", "dark", busyDark],
] as const) {
  test(`${unit} matches the React sizes and fills (${scheme})`, async () => {
    const app = await openUnit(unit, { colorScheme: scheme });
    for (const node of reference.nodes) {
      const selector = `id:${node.testID}`;
      const box = app.layout(selector);
      expectReactBox({ id: node.testID, width: box?.width, height: box?.height }, { id: node.testID, width: node.bounds.width, height: node.bounds.height });
      expectReactBox({ id: selector, fill: app.viewStyle(selector)?.backgroundColor ?? null }, { id: selector, fill: node.background });
    }
  });
}
