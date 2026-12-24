import { expect, open, test } from "nsh/test";

const start = () => open("./reply-ui-block-end-app.tsx", { platform: "macos", width: 600, height: 700 });

test("a block stays as it is when its reply ends", async () => {
  const app = await start();
  await app.press("text:More");
  await app.waitFor("text:The small print");
  await app.press("id:end");
  await app.waitUntil(() => app.count("label:Add a note") > 0);
  expect(app.texts()).toContain("The small print");
});

test("a note written into a block comes back when the block is drawn before its reply is known to have ended", async () => {
  const app = await start();
  await app.press("id:end");
  await app.press("label:Add a note");
  await app.type("label:Note", "Later, please");
  await app.press("id:close");
  await app.waitUntil(() => !app.texts().includes("Plan"));
  await app.press("id:open");
  await app.waitFor("text:Plan");
  await app.press("id:end");
  await app.waitUntil(() => app.value("label:Note") === "Later, please");
});

test("a block whose first line names its language is drawn without that line", async () => {
  const app = await open("./reply-ui-block-end-app.tsx", { platform: "macos", width: 600, height: 700, host: { params: { labeled: "true" } } });
  await app.waitFor("text:Plan");
  expect(app.texts().join(" ")).not.toContain("openui-lang");
  await app.press("text:More");
  await app.waitFor("text:The small print");
});
