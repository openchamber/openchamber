import { expect, open, test } from "nsh/test";

const line = (texts: string[], prefix: string) => texts.find((text) => text.startsWith(prefix)) ?? "";

test("the natively open session is selected in the session store once", async () => {
  const app = await open("./mobile-shell-sync-app.tsx");
  await app.waitFor("text:log:select:A");
  await app.press("id:tick");
  await app.press("id:tick");
  expect(line(app.texts(), "log:")).toBe("log:select:A");
});

test("a draft opened while a session stays open natively survives transcript updates", async () => {
  const app = await open("./mobile-shell-sync-app.tsx");
  await app.waitFor("text:log:select:A");
  await app.press("id:open-draft");
  await app.waitFor("text:draft:open");
  await app.press("id:tick");
  await app.press("id:tick");
  expect(line(app.texts(), "draft:")).toBe("draft:open");
  expect(line(app.texts(), "log:")).toBe("log:select:A");
});

test("a native session that opens while the draft shows does not close the draft", async () => {
  const app = await open("./mobile-shell-sync-app.tsx");
  await app.waitFor("text:log:select:A");
  await app.press("id:open-draft");
  await app.waitFor("text:draft:open");
  await app.press("id:native-b");
  await app.press("id:tick");
  expect(line(app.texts(), "draft:")).toBe("draft:open");
  expect(line(app.texts(), "log:")).toBe("log:select:A");
});

test("a session the store let go of leaves for a draft and can be picked again", async () => {
  const app = await open("./mobile-shell-sync-app.tsx");
  await app.waitFor("text:log:select:A");
  await app.press("id:release");
  await app.waitFor("text:draft:open");
  await app.press("id:again");
  await app.waitFor("text:draft:closed");
  expect(line(app.texts(), "log:")).toBe("log:select:A|select:A");
  await app.press("id:again");
  expect(line(app.texts(), "log:")).toBe("log:select:A|select:A");
});
