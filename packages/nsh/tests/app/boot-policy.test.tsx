import { expect, open, test } from "nsh/test";

test("booting a shell loads the enterprise policy once, as React's App and MobileApp do at startup", async () => {
  const app = await open("./boot-policy-app.tsx");
  await app.waitFor("text:policy:known:false");
  expect(app.texts()).toContain("policy-requests:1");
});

test("booting a shell loads what the chats wait on, as React's sync does at startup", async () => {
  const app = await open("./boot-policy-app.tsx");
  await app.waitFor("text:waits-requested:true");
  await app.waitFor("text:pr-watches-requested:true");
  await app.waitFor("text:auto-reviews-requested:true");
});

test("after a switch to another server, its watches show even though it counts changes from the start", async () => {
  const app = await open("./boot-policy-app.tsx");
  await app.waitFor("text:watched:1");
  await app.press("id:switch-server");
  await app.waitFor("text:watched:2");
});

test("session folders are read again on return to the window, but only once the chat is on screen", async () => {
  const app = await open("./boot-policy-app.tsx");
  await app.waitFor("text:folder-reads:1");
  await app.press("id:return");
  await app.waitFor("text:returned:read 0");
  await app.press("id:show-chat");
  await app.press("id:return");
  await app.waitFor("text:returned:read 1");
});

test("session folders are still read again on return after a switch to another server", async () => {
  const app = await open("./boot-policy-app.tsx");
  await app.waitFor("text:folder-reads:1");
  await app.press("id:show-chat");
  await app.press("id:switch-runtime");
  await app.press("id:return");
  await app.waitFor("text:returned:read 1");
});
