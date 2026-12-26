import { describe, expect, open, test } from "nsh/test";

import { createScopeParser } from "../../src/ui/code-mirror-editor/scope-parser";

const openEditor = async () => {
  const app = await open("./code-mirror-editor-aids-app.tsx", { platform: "linux", width: 900, height: 500 });
  await app.waitFor("text:0-43 1-42");
  return app;
};
const drawnTwice = (app: Awaited<ReturnType<typeof openEditor>>, line: string) => app.texts().filter((text) => text === line).length === 2;
const headers = (app: Awaited<ReturnType<typeof openEditor>>) => ["class Kennel {", "  open() {"].map((line) => drawnTwice(app, line));

describe("the scopes over the text", () => {
  test("the class and the method around the first line in view stay at the top while scrolling, and leave with them", async () => {
    const app = await openEditor();
    expect(headers(app)).toEqual([false, false]);
    await app.press("label:Into the method");
    await app.waitUntil(() => headers(app).every(Boolean));
    await app.press("label:Past the class");
    await app.waitUntil(() => !headers(app).some(Boolean));
    await app.press("label:Into the method");
    await app.waitUntil(() => headers(app).every(Boolean));
    await app.press("label:To the top");
    await app.waitUntil(() => !headers(app).some(Boolean));
  });

  test("show the edited line", async () => {
    const app = await openEditor();
    await app.press("label:Rename the class");
    await app.press("label:Into the method");
    await app.waitUntil(() => drawnTwice(app, "class Shelter {"));
  });

  test("a phone keeps none", async () => {
    const app = await openEditor();
    await app.press("label:Phone");
    await app.waitFor("text:none");
  });
});

describe("the scopes of a file", () => {
  const read = async (path: string, ...texts: string[]) => {
    const parse = await createScopeParser(path);
    const all: string[][] = [];
    for (const text of texts) {
      await new Promise<void>((done) => parse(text, (scopes) => {
        all.push(scopes.map(({ startLine, endLine }) => `${startLine}-${endLine}`));
        done();
      }));
    }
    return all;
  };

  test("are its functions, methods and types over several lines, arrow functions included", async () => {
    expect(await read("/repo/a.ts", "const walk = () => {\n  run();\n};\nfunction one() {}\ninterface Dog {\n  name: string;\n}\nconst list = [\n  1,\n];\n"))
      .toEqual([["0-2", "4-6"]]);
    expect(await read("/repo/a.py", "class Dog:\n    def bark(self):\n        return 1\n")).toEqual([["0-2", "1-2"]]);
  });

  test("follow an edit of the text", async () => {
    expect(await read("/repo/a.ts", "function a() {\n  run();\n}\n", "\n\nfunction a() {\n  run();\n  run();\n}\n", ""))
      .toEqual([["0-2"], ["2-5"], []]);
  });

  test("leave out headings and files without a parser", async () => {
    expect(await read("/repo/a.md", "# One\n\ntext\n\n## Two\n")).toEqual([[]]);
    expect(await read("/repo/a.unknown", "function a() {\n}\n")).toEqual([[]]);
  });
});
