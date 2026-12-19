import { expect, open, test } from "nsh/test";

const start = async () => {
  const app = await open("./session-context-app.tsx", { platform: "macos", width: 520, height: 420 });
  await app.waitFor("text:Shown: first-one");
  return app;
};

test("a step of a running agent shows without waiting for the session to go idle", async () => {
  const app = await start();
  await app.press("label:Agent step");
  await app.waitFor("text:Shown: first-one first-two");
});

test("a failed refresh keeps the shown messages and recovers on its own", async () => {
  const app = await start();
  await app.press("label:Fail messages");
  await app.press("label:Agent step");
  await app.waitFor("text:Reads: 2");
  expect(app.texts()).toContain("Shown: first-one");
  await app.press("label:Recover");
  await app.waitFor("text:Shown: first-one first-two");
});

test("messages show when only the session record could not be read", async () => {
  const app = await start();
  await app.press("label:Fail session");
  await app.press("label:Second session");
  await app.waitFor("text:Shown: second-one");
  expect(app.texts()).toContain("Session: unknown");
  await app.press("label:Recover");
  await app.waitFor("text:Session: Title of second");
});

test("another session never shows the previous one's messages", async () => {
  const app = await start();
  await app.press("label:Fail messages");
  await app.press("label:Second session");
  await app.waitFor("text:Reads: 2");
  expect(app.texts()).toContain("Shown: nothing");
  expect(app.texts()).toContain("Session: Title of second");
});

test("a streaming reply moves the page on without a read, several deltas in one redraw", async () => {
  const app = await start();
  await app.press("label:Reply starts");
  await app.waitFor("text:Shown: first-one reply");
  const drawn = () => Number(app.texts().find((text) => text.startsWith("Drawn: "))?.slice(7));
  const before = drawn();
  await app.press("label:Reply streams");
  await app.waitFor("text:Text: Hello");
  expect(drawn()).toBe(before + 1);
  expect(app.texts()).toContain("Reads: 1");
});

test("a prompt that waits in the session's inbox counts after the messages", async () => {
  const app = await start();
  await app.press("label:Prompt waits");
  await app.waitFor("text:Shown: first-one first-waiting");
});

test("a prompt handed to the agent while the records are read still shows", async () => {
  const app = await start();
  await app.press("label:Delivered during a read");
  await app.waitFor("text:Shown: first-one first-two");
  expect(app.texts()).toContain("Reads: 3");
});
