import { expect, open, test } from "nsh/test";

const start = async () => {
  const app = await open("./account-sign-ins-app.tsx", { platform: "linux", width: 1000, height: 1200 });
  await app.waitFor("text:Claude Code · cli");
  return app;
};

test("Account offers the logins of other machines, and a typed token survives a failed save and a sync, then signs in", async () => {
  const app = await start();
  await app.press("id:sign-ins-here-too-row-0-action");
  await app.waitFor("label:Personal access token");
  await app.type("label:Personal access token", "token-123");
  await app.press("role:button[Save changes]");
  await app.waitFor("text:Linear · product");
  expect(app.value("label:Personal access token")).toBe("token-123");
  await app.waitUntil(() => app.accessibility("role:button[Save changes]")?.disabled === false);
  await app.press("role:button[Save changes]");
  await app.waitUntil(() => app.texts().includes("https://code.example.test token-123 https://code.example.test token-123"));
  await app.waitUntil(() => app.count("id:sign-ins-here-too-dialog") === 0);
  await app.waitUntil(() => !app.texts().some((text) => text.startsWith("Forge")));
});

test("the Claude Code login offers the sign-in the server lists", async () => {
  const app = await start();
  await app.press("id:sign-ins-here-too-row-1-action");
  await app.waitFor("text:Claude subscription");
  expect(app.count("role:dialog[Sign in to Claude Code]")).toBe(1);
});
