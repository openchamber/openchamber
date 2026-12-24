import { expect, open, test } from "nsh/test";

const start = () => open("./composer-autocomplete-typing-app.tsx", { platform: "macos", width: 800, height: 700 });

test("typing filters the open command list without loading the commands again", async () => {
  const app = await start();
  await app.waitFor("text:/undo");
  await app.host.send("type", { open: "command", query: "und" });
  await app.waitUntil(() => app.count("text:/compact") === 0);
  expect(app.count("text:/undo")).toBe(1);
  expect(app.texts()).toContain("command loads 1");
});

test("a list at the caret keeps its bottom edge when typing changes its height", async () => {
  const app = await start();
  await app.host.send("type", { open: "mention", query: "" });
  await app.waitFor("text:@write");
  const before = app.layout("id:popups-mention");
  await app.host.send("type", { open: "mention", query: "explore" });
  await app.waitUntil(() => app.count("text:@write") === 0);
  const after = app.layout("id:popups-mention");
  if (!before || !after) throw new Error("The mention list is not shown");
  expect(after.height).toBeLessThan(before.height);
  expect(after.y + after.height).toBe(before.y + before.height);
});
