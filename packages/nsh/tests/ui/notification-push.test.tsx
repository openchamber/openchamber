import { expect, open, test } from "nsh/test";

test("a later opening shows the last push state at once, before the browser answers again", async () => {
  const app = await open("./notification-push-app.tsx", {});
  const row = "id:page-push-enable";
  const pushed = () => app.accessibility(row)?.pressed;
  await app.waitUntil(() => pushed() === "true");
  const reopen = async () => {
    await app.press("id:toggle");
    expect(app.count(row)).toBe(0);
    await app.press("id:toggle");
  };
  await reopen();
  expect(pushed()).toBe("true");
  await app.press(row);
  await app.waitUntil(() => pushed() === "false");
  await reopen();
  expect(pushed()).toBe("false");
});
