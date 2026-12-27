import { expect, open, test } from "nsh/test";

test("a Mac whose own server is missing says so, offers Retry and shows no composer", async () => {
  const app = await open("./App.tsx", { platform: "macos", width: 1280, height: 800 });
  await app.waitUntil(() => app.count("text:Could not start or connect to the local OpenChamber server.") === 1);
  expect(app.count("text:Retry")).toBe(1);
  expect(app.count("id:composer-box")).toBe(0);
});

test("the diagnostic data screen opens on the native store without a server", async () => {
  const app = await open("./tests/app/data-screen-app.tsx", { platform: "macos" });
  expect(app.shows("id:data-screen")).toBe(true);
  expect(app.texts()).toContain("No project");
  expect(app.texts()).toContain("0 messages");
});

test("opens the chat window on the transcript fixture", async () => {
  const app = await open("./App.tsx", { platform: "macos", width: 1280, height: 800, host: { params: { fixtures: "tests/fixtures/transcript-small" } } });
  await app.waitUntil(() => app.texts().includes("Так, виправ у retry.ts."), { timeout: 5000 });
  expect(app.texts()).toContain("openchamber");
  expect(app.texts()).toContain("perf: long agent 100");
});
