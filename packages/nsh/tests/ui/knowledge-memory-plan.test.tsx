import { expect, open, test } from "nsh/test";

test("the Memory tab lists the memory it is given, and a saved plan view loads its document instead of drawing an empty body", async () => {
  const app = await open("./knowledge-memory-plan-app.tsx", { platform: "macos", width: 900, height: 560 });
  await app.waitUntil(() => app.texts().includes("Release cadence"));
  await app.waitFor("id:plan-load-error", { timeout: 8000 });
  expect(app.texts()).toContain("Release cadence");
});

test("an open note uses the panel's height and accepts typing in its editor", async () => {
  const app = await open("./knowledge-memory-plan-app.tsx", { platform: "macos", width: 900, height: 560 });
  await app.press("id:panel-tab-notes");
  await app.press("id:panel-notes-n1");
  const editor = "id:panel-notes-detail-body-editor";
  await app.waitFor(editor);
  expect(app.layout(editor)?.height ?? 0).toBeGreaterThan(100);
  await app.type(editor, "browser proof");
  expect(app.texts().join("\n")).toContain("browser proof");
});

test("opening a saved plan keeps its checklist progress visible", async () => {
  const app = await open("./knowledge-memory-plan-app.tsx", { platform: "macos", width: 900, height: 560 });
  await app.press("id:panel-tab-plans");
  await app.press("text:Release plan");
  await app.waitFor("id:header");
  expect(app.texts()).toContain("0/1");
});
