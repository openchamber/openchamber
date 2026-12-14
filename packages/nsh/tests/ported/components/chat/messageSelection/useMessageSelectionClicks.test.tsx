import { expect, open, test } from "nsh/test";

const fixture = () => open("./useMessageSelectionClicks-app.tsx", { platform: "macos" });

test("only marked messages in the selecting session intercept a child action", async () => {
  const app = await fixture();
  await app.press("id:unit");
  expect(app.texts()).toContain("normal child action");
  await app.press("id:select");
  await app.press("id:unit");
  expect(app.texts()).toContain("toggle:fixture-session:answer:last");
  await app.press("id:unmarked");
  expect(app.texts()).toContain("normal child action");
});

test("Shift sends the ordered session units, including unmounted ones, with an empty fallback", async () => {
  const app = await fixture();
  await app.press("id:select");
  await app.press("id:range");
  expect(app.texts()).toContain("range:fixture-session:answer:last:prompt:first,answer:first,prompt:unmounted,answer:last");
  await app.press("id:no-directory");
  await app.press("id:range");
  expect(app.texts()).toContain("range:fixture-session:answer:last:");
});
