import { expect, open, test } from "nsh/test";

async function openWithDrafts() {
  const app = await open("./commit-box-app.tsx");
  await app.press("id:draft");
  await app.press("id:web");
  await app.press("id:draft");
  await app.press("id:api");
  return app;
}

test("committing sends staged paths without restaging, and updates only the original repository draft", async () => {
  const app = await openWithDrafts();
  await app.press("id:commit");
  expect(app.storage().commit).toBe('{"path":"/api","message":"/api: draft","options":{"files":["src/index.ts"],"stageFiles":[]}}');
  await app.press("id:web");
  expect(app.texts()).toContain("busy:idle");
  await app.press("id:commit-failure");
  await app.press("id:api");
  expect(app.texts()).toContain("draft: /api: draft ");
  await app.press("id:commit");
  await app.press("id:web");
  await app.press("id:commit-success");
  await app.waitUntil(() => app.storage().status === "/api");
  expect(app.texts()).toContain("draft: /web: draft ");
  await app.press("id:api");
  expect(app.texts()).toContain("draft:");
});

test("commit and sync pushes and refreshes the repository captured at the press", async () => {
  const app = await openWithDrafts();
  await app.press("id:commit-sync");
  await app.press("id:web");
  await app.press("id:commit-success");
  await app.waitUntil(() => app.storage().status === "/api");
  expect(app.storage().push).toBe("/api");
  expect(app.storage().branches).toBe("/api");
  expect(app.storage().log).toBe('{"path":"/api","maxCount":25}');
  expect(app.texts()).toContain("draft: /web: draft ");
});

test("generated text and highlights stay in the originating repository, including a result without a subject", async () => {
  const app = await openWithDrafts();
  await app.press("id:generate");
  expect(app.storage().generate).toBe('{"path":"/api","files":["src/index.ts"]}');
  await app.press("id:web");
  expect(app.texts()).toContain("generation:false");
  await app.press("id:generate-subject");
  expect(app.texts()).toContain("draft: /web: draft ");
  expect(app.storage()["generation-focused"]).toBeUndefined();
  await app.press("id:api");
  await app.waitUntil(() => app.texts().includes("draft:Generated"));
  expect(app.texts()).toContain("highlights:Change");
  await app.press("id:generate");
  await app.press("id:generate-no-subject");
  await app.waitUntil(() => app.texts().includes("highlights:Other"));
  expect(app.texts()).toContain("draft:Generated");
  expect(app.storage()["generation-focused"]).toBe("/api");
});
