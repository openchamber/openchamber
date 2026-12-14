import { expect, open, test } from "nsh/test";

const fixture = () => open("./useFoldMotion-app.tsx", { platform: "macos" });

test("captures the outgoing rows before an explicit close, then replays and cleans up", async () => {
  const app = await fixture();
  await app.press("id:manual");
  expect(app.texts()).toContain("capture:line:sample:work");
  expect(app.texts()).toContain('toggle:line:sample:{"open":false}');
  await app.waitUntil(() => app.texts().includes("replay:line:sample"));
  await app.press("id:session");
  expect(app.texts()).toContain("motion stopped");
});

test("automatic motion above the reader and deep toggles do not capture a fold", async () => {
  const above = await fixture();
  await above.press("id:above");
  expect(above.texts()).not.toContain("capture:line:sample:work");
  const deep = await fixture();
  await deep.press("id:deep");
  expect(deep.texts()).toContain('toggle:line:sample:{"open":false,"deep":true}');
  expect(deep.texts()).not.toContain("capture:line:sample:work");
});

test("an automatic fold in the viewport captures the settled turn's outgoing rows", async () => {
  const app = await fixture();
  await app.press("id:settle");
  expect(app.texts()).toContain("capture:line:sample:work");
  await app.waitUntil(() => app.texts().includes("replay:line:sample"));
});
