import { expect, open, test } from "nsh/test";

const start = async () => {
  const app = await open("./mcp-skills-support-app.tsx", { platform: "web", width: 400, height: 300 });
  await app.press("id:toggle");
  await app.waitFor("text:supported, asked 1");
  await app.press("id:toggle");
  await app.waitFor("text:unknown, asked 1");
  return app;
};

test("a later opening knows at once whether OpenCode supports skills from MCP and asks again behind the page", async () => {
  const app = await start();
  await app.press("id:silent");
  await app.press("id:toggle");
  await app.waitFor("text:supported, asked 2");
});

test("a later opening follows an OpenCode that became older", async () => {
  const app = await start();
  await app.press("id:older");
  await app.press("id:toggle");
  await app.waitFor("text:unknown, asked 2");
});

test("a change in the list of machines does not ask again while Settings is open", async () => {
  const app = await start();
  await app.press("id:toggle");
  await app.waitFor("text:supported, asked 2");
  await app.press("id:machines");
  await app.wait(300);
  expect(app.shows("text:supported, asked 2")).toBe(true);
});
