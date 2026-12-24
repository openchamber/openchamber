import { expect, open, test } from "nsh/test";

const options = { width: 900, height: 760, platform: "macos" } as const;
const line = (texts: string[], prefix: string) => texts.find((text) => text.startsWith(prefix)) ?? "";

test("in selection mode a press marks the chat with its child chats instead of opening it, and Shift marks a range", async () => {
  const app = await open("./sidebar-select-app.tsx", options);
  await app.waitFor("text:Chat three");
  await app.keyboard.press("f6");
  await app.press("text:Chat one");
  await app.waitUntil(() => app.texts().includes("selected:c0,m0"));
  await app.keyboard.down("shift");
  await app.press("text:Chat three");
  await app.keyboard.up("shift");
  await app.waitUntil(() => app.texts().includes("selected:c0,m0,m1,m2"));
  await app.press("text:Chat two");
  await app.waitUntil(() => app.texts().includes("selected:c0,m0,m2"));
  expect(line(app.texts(), "log:")).toBe("log:");
});

test("outside selection mode a press opens the chat and a Shift press opens it in the side panel", async () => {
  const app = await open("./sidebar-select-app.tsx", options);
  await app.waitFor("text:Chat three");
  await app.keyboard.down("shift");
  await app.press("text:Chat two");
  await app.keyboard.up("shift");
  await app.waitUntil(() => line(app.texts(), "log:").includes("panel:/work/beta:session:m1"));
  expect(line(app.texts(), "log:")).not.toContain("open:m1");
  await app.press("text:Chat two");
  await app.waitUntil(() => line(app.texts(), "log:").includes("open:m1"));
});

test("archiving a selection acts on a chat that was listed after the sidebar opened", async () => {
  const app = await open("./sidebar-select-app.tsx", options);
  await app.waitFor("text:Chat three");
  await app.keyboard.press("f7");
  await app.waitFor("text:Chat four");
  await app.keyboard.press("f6");
  await app.press("text:Chat four");
  await app.waitUntil(() => app.texts().includes("selected:m3"));
  await app.press("label:Archive >> nth=0");
  await app.waitFor("role:dialog");
  await app.press("role:dialog >> label:Archive");
  await app.waitUntil(() => line(app.texts(), "log:").includes("archive:m3"));
});

test("one confirmation archives a child chat that is loaded but not listed together with its parent", async () => {
  const app = await open("./sidebar-select-app.tsx", options);
  await app.waitFor("text:Chat three");
  await app.keyboard.press("f8");
  await app.waitUntil(() => app.texts().includes("selected:m1,x0"));
  await app.press("label:Archive >> nth=0");
  await app.waitFor("role:dialog");
  await app.press("role:dialog >> label:Archive");
  await app.waitUntil(() => line(app.texts(), "log:").includes("archive:m1,x0"));
});

test("a chat is read before it opens: on a press, after a rest of the pointer, and beside the open one", async () => {
  const app = await open("./sidebar-select-app.tsx", options);
  await app.waitFor("text:Chat three");
  await app.press("text:Chat three");
  await app.waitUntil(() => line(app.texts(), "ahead:") === "ahead:m2");
  await app.keyboard.press("f9");
  await app.waitUntil(() => line(app.texts(), "ahead:").includes("m1") || line(app.texts(), "ahead:").includes("c0"));
  expect(line(app.texts(), "ahead:").split(/[:,]/)).not.toContain("m0");
});

test("in selection mode a press reads no chat ahead", async () => {
  const app = await open("./sidebar-select-app.tsx", options);
  await app.waitFor("text:Chat three");
  await app.keyboard.press("f6");
  await app.press("text:Chat one");
  await app.waitUntil(() => app.texts().includes("selected:c0,m0"));
  expect(line(app.texts(), "ahead:")).toBe("ahead:");
});
