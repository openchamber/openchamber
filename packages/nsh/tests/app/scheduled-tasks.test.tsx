import { expect, open, test } from "nsh/test";

import { createProjectIdFromPath } from "@/lib/projectId";

const openPage = (params: { [name: string]: string } = {}) => open("./scheduled-tasks-app.tsx", { width: 1000, height: 900, platform: "macos", host: { params } });
const TASKS_PATH = `/api/projects/${createProjectIdFromPath("/work/beta")}/scheduled-tasks`;
const LOAD_FAILED = "Failed to load scheduled tasks";

test("a project without tasks reads the active project's list and shows no error", async () => {
  const app = await openPage();
  await app.waitUntil(() => app.texts().includes("No scheduled tasks yet."));
  expect(app.texts()).toContain(`GET ${TASKS_PATH}`);
  expect(app.texts()).not.toContain(LOAD_FAILED);
});

test("a list the server cannot read shows the server's reason", async () => {
  const app = await openPage({ locked: "true" });
  await app.waitUntil(() => app.texts().includes("Task store is locked"));
  expect(app.texts()).toContain(`GET ${TASKS_PATH}`);
});

test("editing opens the stored task and saves it whole", async () => {
  const app = await openPage({ tasks: "one" });
  await app.waitFor("id:scheduled-tasks-task-nightly-edit");
  await app.press("id:scheduled-tasks-task-nightly-edit");
  await app.waitUntil(() => app.texts().includes("Save"));
  await app.press("text:Save");
  await app.waitUntil(() => app.texts().some((text) => text.includes(`PUT ${TASKS_PATH}`)));
  expect(app.texts()).toContain("Nightly triage:false:Triage the new issues.");
});
