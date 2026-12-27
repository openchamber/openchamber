import { expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

const openSidebar = (scenario: string) => open("./sidebar-show-more-app.tsx", {
  platform: "macos", width: 1000, height: 800, host: { params: { scenario } },
});
const topOf = (app: App, selector: string): number => {
  const layout = app.layout(selector);
  if (!layout) throw new Error(`${selector} is not on screen`);
  return layout.y;
};

test("an open child chat is listed past its parent's Show more", async () => {
  const app = await openSidebar("nested");
  await app.waitFor("text:Chat 1");
  await app.press("label:Expand subsessions");
  await app.waitFor("text:Nested 1");
  expect(app.texts()).not.toContain("Nested 6");
  await app.press("id:open-nested");
  await app.waitFor("text:Nested 6");
  expect(app.texts()).not.toContain("Nested 5");
});

test("folding a project puts its Show more back to the first chats", async () => {
  const app = await openSidebar("nested");
  await app.waitFor("text:Chat 3");
  await app.press("text:Show more");
  await app.waitFor("text:Chat 6");
  await app.press("text:Alpha");
  await app.waitUntil(() => !app.texts().includes("Chat 1"));
  await app.press("text:Alpha");
  await app.waitFor("text:Chat 3");
  expect(app.texts()).not.toContain("Chat 6");
});

test("a worktree with only archived chats keeps its place by their time", async () => {
  const app = await openSidebar("worktree");
  await app.waitFor("text:parity-checkout");
  expect(topOf(app, "text:Chat 8")).toBeLessThan(topOf(app, "text:parity-checkout"));
  expect(topOf(app, "text:parity-checkout")).toBeLessThan(topOf(app, "text:Beta chat"));
});
