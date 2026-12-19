import { expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

const start = () => open("./knowledge-targets-app.tsx", { platform: "macos", width: 1300, height: 720 });
const calls = (app: App): string[] => JSON.parse(app.storage().calls ?? "[]");

const editMemory = async () => {
  const app = await start();
  await app.press("text:Memory one");
  await app.type("id:panel-memory-view-body", " edited");
  return app;
};

test("an edited memory is saved in its own scope after the other scope is picked", async () => {
  const app = await editMemory();
  await app.press("id:panel-memory-scope-global");
  await app.waitUntil(() => calls(app).length > 0);
  expect([...new Set(calls(app))]).toEqual(["memory:project:/one:memory-one:Body edited"]);
});

test("an edited memory is saved in its own project after another one is opened", async () => {
  const app = await editMemory();
  await app.press("label:Other project");
  await app.waitUntil(() => calls(app).some((entry) => entry.startsWith("memory:")));
  expect(calls(app)).toContain("memory:project:/one:memory-one:Body edited");
});

test("a note typed on one server is never written to the next one", async () => {
  const app = await start();
  await app.press("id:panel-tab-notes");
  await app.press("id:panel-notes-note-one");
  await app.type("id:panel-notes-detail-body-editor", "draft");
  await app.setViewport(1200, 720);
  await app.waitFor("text:Server other");
  await app.wait(1500);
  expect(calls(app).filter((entry) => entry.startsWith("note:"))).toEqual([]);
});

test("a failed plan pin shows the error of the project it was pressed in", async () => {
  const app = await start();
  await app.press("id:panel-tab-plans");
  await app.hover("id:panel-plans-row-plan-one");
  await app.press("id:panel-plans-row-plan-one-pin");
  await app.waitFor("text:Pin waits");
  await app.press("label:Other project");
  await app.press("label:Fail the pin");
  await app.waitFor("text:error of one");
  expect(app.texts()).not.toContain("error of two");
});

test("an edited plan is saved by the document it was typed in", async () => {
  const app = await start();
  await app.type("id:document-editor", "!");
  await app.press("label:Other project");
  await app.waitUntil(() => calls(app).some((entry) => entry.startsWith("plan:")));
  expect(calls(app).filter((entry) => entry.startsWith("plan:"))).toEqual(["plan:one:one:!# one"]);
});
