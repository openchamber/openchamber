import { expect, open, test } from "nsh/test";

const opened = async () => {
  const app = await open("./work-status-sections-app.tsx", { width: 600, height: 400, platform: "macos" });
  await app.wait(400);
  return app;
};

test("a chat whose turn already runs shows the turn before it, and a chat left keeps its own last turn", async () => {
  const app = await opened();
  expect(app.texts()).toContain("left-a9000");
  await app.press("id:open-running");
  await app.wait(400);
  expect(app.texts()).toContain("running-a1000");
  await app.press("id:go-back");
  await app.wait(400);
  expect(app.texts()).toContain("left-a9000");
});

test("a turn that starts before the messages load still gets the turn before it once they arrive", async () => {
  const app = await opened();
  await app.press("id:open-late");
  await app.press("id:start-turn");
  await app.wait(400);
  expect(app.texts()).toContain("no figures");
  await app.press("id:load");
  await app.wait(400);
  expect(app.texts()).toContain("late-a1000");
});

test("a running turn whose status comes after its messages is not taken for the turn before it", async () => {
  const app = await opened();
  await app.press("id:open-ended");
  await app.wait(400);
  await app.press("id:start-turn");
  await app.wait(400);
  expect(app.texts()).toContain("ended-a1000");
  await app.press("id:turn-ended");
  await app.wait(400);
  expect(app.texts()).toContain("ended-a9000");
});

test("a chat whose messages failed to load gets its figures once a retry loads the history", async () => {
  const app = await opened();
  await app.press("id:open-broken");
  await app.wait(400);
  expect(app.texts()).toContain("no figures");
  await app.press("id:history-loaded");
  await app.wait(400);
  expect(app.texts()).toContain("broken-a9000");
});
