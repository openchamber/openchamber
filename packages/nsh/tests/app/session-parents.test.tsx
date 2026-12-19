import { expect, open, test } from "nsh/test";

test("the parents of a running session can be read outside a component, as the status check does on start", async () => {
  const app = await open("./session-parents-app.tsx");
  await app.press("id:read");
  await app.waitUntil(() => app.texts().includes("parents 0"));
  expect(app.texts()).toContain("parents 0");
});
