import { expect, open, test } from "nsh/test";

const COMPOSER = "id:knowledge-todos-composer-field";
const EDITOR = "id:knowledge-todos-todo-first-editor";

const start = async () => {
  const app = await open("./knowledge-panel-app.tsx", { platform: "macos", width: 580, height: 580 });
  await app.waitFor("text:write the tests");
  return app;
};

test("a todo being edited keeps its text when an agent adds another one", async () => {
  const app = await start();
  await app.press("id:knowledge-todos-todo-first-text");
  await app.type(EDITOR, "write the docs");
  await app.press("label:Agent adds");
  await app.waitFor("text:from the agent");
  expect(app.texts().join("\n")).toContain("write the docs");
});

test("the same project read again leaves an unsaved todo in place", async () => {
  const app = await start();
  await app.type(COMPOSER, "half a todo");
  await app.press("label:Same project again");
  expect(app.value(COMPOSER)).toBe("half a todo");
});

test("an unsaved todo stays with its project", async () => {
  const app = await start();
  await app.type(COMPOSER, "half a todo");
  await app.press("label:Other project");
  await app.waitUntil(() => !app.value(COMPOSER));
  await app.press("label:First project");
  await app.waitUntil(() => app.value(COMPOSER) === "half a todo");
});

test("the same project read again keeps the open entry and the search, another project closes them", async () => {
  const app = await start();
  await app.press("label:Show notes");
  await app.press("id:knowledge-search");
  await app.type("id:knowledge-search-field-input", "kept");
  await app.press("label:Same project again");
  expect(app.value("id:knowledge-search-field-input")).toBe("kept");
  await app.press("id:knowledge-notes-kept");
  await app.waitFor("id:knowledge-notes-detail");
  await app.press("label:Same project again");
  expect(app.shows("id:knowledge-notes-detail")).toBe(true);
  await app.press("label:Other project");
  await app.waitUntil(() => !app.shows("id:knowledge-notes-detail"));
  expect(app.shows("id:knowledge-search-field-input")).toBe(false);
});
