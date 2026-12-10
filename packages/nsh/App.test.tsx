import { expect, open, test } from "nsh/test";

test("opens the shell with the native crate linked", async () => {
  const app = await open("./App.tsx", { platform: "macos", width: 1280, height: 800 });
  expect(app.texts()).toContain("OpenChamber");
  expect(app.texts()).toContain("native 0.1.0");
  expect(app.shows("id:composer-box")).toBe(true);
  expect(app.shows("id:data-screen")).toBe(false);
});

test("keeps the diagnostic data screen available when explicitly requested", async () => {
  const app = await open("./App.tsx", { platform: "macos", host: { params: { dataDiagnostics: "true" } } });
  expect(app.shows("id:data-screen")).toBe(true);
  expect(app.shows("id:composer-box")).toBe(false);
  await app.press("id:timing-read");
  expect(app.texts().some((text) => text.startsWith("wakes "))).toBe(true);
});

test("opens the chat window on the transcript fixture", async () => {
  const app = await open("./App.tsx", { platform: "macos", width: 1280, height: 800, host: { params: { fixtures: "tests/fixtures/transcript-small" } } });
  await app.waitUntil(() => app.texts().includes("Так, виправ у retry.ts."), { timeout: 5000 });
  expect(app.texts()).toContain("openchamber");
  expect(app.texts()).toContain("perf: long agent 100");
});
