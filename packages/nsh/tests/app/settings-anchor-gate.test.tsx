import { open, test } from "nsh/test";

test("Skills shows the box for skills from MCP servers once OpenCode says that it supports them", async () => {
  const app = await open("./settings-anchor-gate-app.tsx", { platform: "web", width: 1200, height: 800 });
  await app.press("id:open");
  await app.waitFor("text:Skills from MCP servers");
});
