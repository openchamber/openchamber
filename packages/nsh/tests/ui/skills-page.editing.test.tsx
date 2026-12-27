import { expect, test } from "nsh/test";

import { openUnit, probeCount } from "../helpers/open-unit";

const open = (state: string, params: Record<string, string> = {}) =>
  openUnit("skills-page", { width: 1000, height: 1100 }, { ...params, state: `skills-page-${state}` });

test("an edit is saved when leaving the field opens another skill", async () => {
  const app = await open("installed", { controls: "1" });
  const description = "id:skills-page-installed-description";
  await app.waitUntil(() => app.value(description) === "one");
  await app.clear(description);
  await app.type(description, "Quick");
  await app.type("id:skills-page-installed-focus-two", "x");
  await app.waitUntil(() => probeCount(app, "skills-page-installed:save:one:/repo:Quick:initial") === 1);
  await app.waitUntil(() => app.value(description) === "two");
  expect(probeCount(app, "skills-page-installed:save:two:/repo:Quick:initial")).toBe(0);
});

test("edits of two skills behind one running save are both written", async () => {
  const app = await open("save-pending");
  const id = (part: string) => `id:skills-page-save-pending-${part}`;
  const write = (name: string, text: string, body: string) => probeCount(app, `skills-page-save-pending:save:${name}:/repo:${text}:${body}`);
  const edit = async (text: string) => {
    await app.clear(id("description"));
    await app.type(id("description"), text);
    await app.keyboard.press("tab");
  };
  await app.waitUntil(() => app.value(id("description")) === "one");
  await edit("First");
  await app.waitUntil(() => write("one", "First", "initial") === 1);
  await edit("Second");
  await app.press(id("select-two"));
  await app.waitUntil(() => app.value(id("description")) === "two");
  await edit("Other");
  expect(write("one", "Second", "initial")).toBe(0);
  await app.press(id("finish-write"));
  await app.waitUntil(() => write("one", "Second", "initial") === 1);
  expect(write("two", "Other", "second text")).toBe(0);
  await app.press(id("finish-write"));
  await app.waitUntil(() => write("two", "Other", "second text") === 1);
});

test("a new skill created under the name the form opened with closes the form", async () => {
  const app = await open("draft");
  const create = "id:skills-page-draft-create";
  await app.waitFor("id:skills-page-draft-editor");
  await app.press(create);
  await app.waitUntil(() => probeCount(app, "skills-page-draft:selected:new-skill") === 1);
  await app.waitUntil(() => app.count(create) === 0);
});

test("a file name can be typed key by key and the file is added", async () => {
  const app = await open("draft");
  const id = (part: string) => `id:skills-page-draft-${part}`;
  await app.waitFor(id("add-file"));
  await app.press(id("add-file"));
  await app.waitFor(id("file-path"));
  await app.type(id("file-path"), "a");
  for (const key of ["b", "c"]) await app.keyboard.press(key);
  expect(app.value(id("file-path"))).toBe("abc");
  await app.press(id("file-create"));
  await app.waitFor("text:abc");
  expect(app.count(id("file-dialog"))).toBe(0);
});
