import { describe, expect, open, test } from "nsh/test";

import { currentMatch, engineReplacement, findMatches, lineStarts, selectionsOfMatches } from "../../src/ui/code-mirror-editor/search-matches";

const openEditor = () => open("./code-mirror-editor-find-app.tsx", { platform: "linux", width: 900, height: 700 });
type App = Awaited<ReturnType<typeof openEditor>>;

const openFind = async (app: App) => {
  await app.press("label:Focus editor");
  await app.keyboard.press("mod+f");
  await app.waitFor("label:Find");
};
const findCat = async (app: App) => {
  await openFind(app);
  await app.type("label:Find", "cat");
  await app.waitFor("text:1/3");
};
const counts = (app: App, labels: string[]) => labels.map((label) => app.count(`label:${label}`));

describe("the find bar", () => {
  test("counts the matches and steps through them in both directions, past the ends", async () => {
    const app = await openEditor();
    await findCat(app);
    await app.press("label:next");
    await app.press("label:next");
    await app.waitFor("text:2/3");
    await app.press("label:previous");
    await app.waitFor("text:1/3");
    await app.press("label:previous");
    await app.waitFor("text:3/3");
  });

  test("F3 finds the next match with the bar closed", async () => {
    const app = await openEditor();
    await findCat(app);
    await app.keyboard.press("escape");
    await app.waitUntil(() => app.count("label:Find") === 0);
    await app.keyboard.press("f3");
    await app.keyboard.press("f3");
    expect(app.count("label:Find")).toBe(0);
    await app.keyboard.press("x");
    await app.waitUntil(() => app.texts().some((text) => text.includes("const dog = x;")));
  });

  test("Enter and Shift+Enter step from the field, F3 steps from the text", async () => {
    const app = await openEditor();
    await findCat(app);
    await app.keyboard.press("enter");
    await app.keyboard.press("enter");
    await app.waitFor("text:2/3");
    await app.keyboard.press("shift+enter");
    await app.waitFor("text:1/3");
    await app.press("label:Focus editor");
    await app.keyboard.press("f3");
    await app.waitFor("text:2/3");
  });

  test("the options narrow the matches", async () => {
    const app = await openEditor();
    await findCat(app);
    await app.press("label:match case");
    await app.waitFor("text:1/2");
    await app.press("label:by word");
    await app.waitFor("text:1/1");
  });

  test("replaces one match, then all of them", async () => {
    const app = await openEditor();
    await findCat(app);
    await app.press("label:next");
    await app.type("label:Replace", "cow");
    await app.press("label:replace");
    await app.waitUntil(() => app.texts().some((text) => text.includes("const cow = 1;\nconst dog = Cat;")));
    await app.press("label:replace all");
    await app.waitUntil(() => app.texts().some((text) => text.includes("const cow = 1;\nconst dog = cow;\nreturn cows;")));
  });

  test("selects every match", async () => {
    const app = await openEditor();
    await findCat(app);
    await app.press("label:all");
    await app.waitFor("text:selected 3");
  });

  test("starts from the selected text", async () => {
    const app = await openEditor();
    await app.press("label:Select dog");
    await app.keyboard.press("mod+f");
    await app.waitUntil(() => app.count("label:Find") === 1 && app.value("label:Find") === "dog");
  });

  test("closes on Escape and remembers its query", async () => {
    const app = await openEditor();
    await findCat(app);
    await app.keyboard.press("escape");
    await app.waitUntil(() => app.count("label:Find") === 0);
    await app.keyboard.press("mod+f");
    await app.waitUntil(() => app.count("label:Find") === 1 && app.value("label:Find") === "cat");
  });

  test("a read-only file can be searched and not replaced in", async () => {
    const app = await openEditor();
    await app.press("label:Read only");
    await openFind(app);
    expect(counts(app, ["next", "previous", "all"])).toEqual([1, 1, 1]);
    expect(counts(app, ["Replace", "replace", "replace all"])).toEqual([0, 0, 0]);
  });

  test("a phone shows one row without the options", async () => {
    const app = await openEditor();
    await app.press("label:Phone");
    await openFind(app);
    expect(counts(app, ["next", "previous", "close"])).toEqual([1, 1, 1]);
    expect(counts(app, ["match case", "regexp", "by word", "all", "Replace"])).toEqual([0, 0, 0, 0, 0]);
  });
});

describe("matches of a query", () => {
  test("a plain query reads \\n as a line break and takes other signs as they are", () => {
    expect(findMatches("a.b\nc", { query: "b\\nc" })).toEqual([{ from: 2, to: 5 }]);
    expect(findMatches("a.b axb", { query: "a.b" })).toEqual([{ from: 0, to: 3 }]);
  });

  test("a regular expression matches line starts, and an unfinished one matches nothing", () => {
    expect(findMatches("a\nb", { query: "^", regex: true })).toEqual([{ from: 0, to: 0 }, { from: 2, to: 2 }]);
    expect(findMatches("a\nb", { query: "(", regex: true })).toEqual([]);
  });

  test("the current match is the selected one, else the next, else the first", () => {
    const matches = [{ from: 2, to: 4 }, { from: 8, to: 10 }];
    expect([[2, 4], [5, 5], [12, 12]].map(([anchor, head]) => currentMatch(matches, anchor, head))).toEqual([0, 1, 0]);
  });

  test("over a thousand matches are not selected", () => {
    const text = "a\n".repeat(1001);
    expect(selectionsOfMatches(lineStarts(text), findMatches(text, { query: "a" }))).toBeNull();
  });

  test("a replacement keeps JavaScript's group references", () => {
    const search = { query: "(a)(b)", regex: true };
    expect(engineReplacement(search, "$2x$& $$ $name $9")).toBe("${2}x${0} $$ $$name $$9");
    expect(engineReplacement({ query: "a" }, "$1\\n")).toBe("$1\n");
  });
});
