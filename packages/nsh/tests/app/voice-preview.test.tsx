import { expect, open, test } from "nsh/test";

test("a preview stopped while its sound is being made cancels the request and never plays", async () => {
  const app = await open("./voice-preview-app.tsx");
  await app.press("id:play");
  await app.waitFor("text:asked");
  expect(app.texts()).toContain("playing say");
  await app.press("id:stop");
  await app.waitFor("text:playing nothing");
  expect(app.texts()).toContain("aborted true");
  await app.press("id:answer");
  await app.waitFor("text:answered");
  expect(app.texts()).toContain("players 0");
});

test("a preview that is being heard falls silent when stopped", async () => {
  const app = await open("./voice-preview-app.tsx");
  await app.press("id:play");
  await app.waitFor("text:asked");
  await app.press("id:answer");
  await app.waitFor("text:sounding");
  expect(app.texts()).toContain("playing say");
  await app.press("id:stop");
  await app.waitFor("text:silent");
  expect(app.texts()).toContain("playing nothing");
});

test("what OpenCode answers instead of sound is shown until it is cleared, and a stopped preview shows none", async () => {
  const app = await open("./voice-preview-app.tsx");
  await app.press("id:play-opencode");
  await app.waitFor("text:asked");
  await app.press("id:refuse");
  await app.waitFor("text:error No credit left");
  expect(app.texts()).toContain("playing nothing");
  await app.press("id:clear");
  await app.waitFor("text:error none");
  await app.press("id:play-opencode");
  await app.press("id:stop");
  await app.press("id:refuse");
  expect(app.texts()).toContain("error none");
});
