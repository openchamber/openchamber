import { expect, open, test } from "nsh/test";

const reads = (texts: string[]) => (texts.find((text) => text.startsWith("log:")) ?? "").split("messages").length - 1;
const part = (name: string) => `id:status-sections-${name}`;

test("the phone's Status tab shows the session's figures and the project in rows sized for a finger", async () => {
  const app = await open("./mobile-workspace-status-app.tsx");
  await app.waitFor(part("primary-context"));
  await app.waitFor("text:main");
  expect(app.layout(part("primary-context"))?.height).toBe(44);
  expect(app.layout(part("primary-branch"))?.height).toBe(44);
  expect(app.layout(part("telemetry-toggle"))?.height).toBe(36);
  expect(app.count(part("primary-session-card"))).toBe(1);
  expect(app.count(part("usage"))).toBe(0);
});

test("the branch row opens the phone's Changes tab", async () => {
  const app = await open("./mobile-workspace-status-app.tsx");
  await app.waitFor(part("primary-branch"));
  await app.press(part("primary-branch"));
  expect(app.texts().some((text) => text.startsWith("log:") && text.endsWith("changes"))).toBe(true);
});

test("a hidden Status tab reads nothing, and reads again when it shows", async () => {
  const app = await open("./mobile-workspace-status-app.tsx");
  await app.waitFor(part("primary-context"));
  expect(reads(app.texts())).toBe(1);
  await app.press("id:toggle");
  await app.waitUntil(() => app.count(part("primary-context")) === 0);
  expect(reads(app.texts())).toBe(1);
  await app.press("id:toggle");
  await app.waitFor(part("primary-context"));
  expect(reads(app.texts())).toBe(2);
});
