import { expect, open, test } from "nsh/test";

test("a second window takes the first one's saved storage, follows its writes and gets answers from its shell", async () => {
  const app = await open("./window-link-app.tsx", {
    platform: "macos",
    storage: { language: "en", "only-here": "stale" },
  });
  await app.waitUntil(() => /^(done|failed.*)$/m.test(app.texts().join("\n")));
  expect(app.texts().join("\n").split("\n")).toEqual([
    "joined:uk:null:kept",
    "own:15",
    "storage:language:uk>null:null",
    "storage:size:15>30:30",
    "chat:own chat",
    "chats:host:b",
    "event:window-3:openchamber:zoom:zoom-in",
    "answers:stable:Unknown desktop command: desktop_unknown",
    "shortcut:true",
    "linked:window-3:openchamber:close-tab",
    "hotkey:false:main window",
    "hotkey:true:mini chat",
    "done",
  ]);
  expect(app.storage()).toMatchObject({ language: "en", "only-here": "stale" });
  expect(app.storage().size).toBeUndefined();
});
