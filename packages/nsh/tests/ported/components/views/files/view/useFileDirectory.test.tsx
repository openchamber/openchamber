import { expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

const listed = (app: App) => app.accessibility("id:listed")?.name;

test("the phone tree lists only folders on screen, and nothing while an open file covers it", async () => {
  const app = await open("./useFileDirectory-app.tsx", { platform: "ios", clock: {} });
  await app.clock?.runFor(300);
  await app.press("id:forget");
  await app.clock?.runFor(16_000);
  expect(listed(app)).toBe("none");

  await app.press("id:close-file");
  await app.waitUntil(() => listed(app) === "/repo/a,/repo/a/x");
});
