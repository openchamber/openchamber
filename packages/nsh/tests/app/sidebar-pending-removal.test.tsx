import { expect, open, test } from "nsh/test";

const start = async () => {
  const app = await open("./sidebar-pending-removal-app.tsx", { width: 900, height: 760, platform: "macos" });
  await app.waitFor("text:Chat three");
  return app;
};
type App = Awaited<ReturnType<typeof start>>;
const chats = (app: App) => ["Chat one", "Chat two", "Chat three"].filter((title) => app.texts().includes(title));
const answered = (app: App) => app.waitUntil(() => app.texts().includes("answers:1"));

test("a chat leaves the list while its archive request runs and comes back when the server refuses", async () => {
  const app = await start();
  await app.keyboard.press("f2");
  await app.waitUntil(() => !app.texts().includes("Chat one"));
  expect(app.texts()).toContain("answers:0");
  expect(chats(app)).toEqual(["Chat two", "Chat three"]);
  await app.keyboard.press("f4");
  await answered(app);
  await app.waitFor("text:Chat one");
});

test("after a successful archive the chat stays hidden until the native list drops it, and a restored chat is listed again", async () => {
  const app = await start();
  await app.keyboard.press("f2");
  await app.waitUntil(() => !app.texts().includes("Chat one"));
  await app.keyboard.press("f6");
  await answered(app);
  expect(chats(app)).toEqual(["Chat two", "Chat three"]);
  await app.keyboard.press("f7");
  expect(chats(app)).toEqual(["Chat two", "Chat three"]);
  await app.keyboard.press("f8");
  await app.waitFor("text:Chat one");
});

test("when only one of two chats is archived, only the refused one comes back", async () => {
  const app = await start();
  await app.keyboard.press("f3");
  await app.waitUntil(() => chats(app).join() === "Chat three");
  await app.keyboard.press("f6");
  await answered(app);
  await app.waitFor("text:Chat two");
  expect(chats(app)).toEqual(["Chat two", "Chat three"]);
});
