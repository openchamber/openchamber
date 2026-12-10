import { expect, test } from "bun:test";
import { chatRootsForHome, isChatDirectoryForHome } from "@/lib/chatDirectoryRoots";

test("configured and canonical roots of the connected server both identify chats", () => {
  const roots = chatRootsForHome({ home: "/home/me", chatsRoot: "/chats", canonicalChatsRoot: "/volume/chats" });
  expect(["/chats/a", "/volume/chats/b", "/volume/other"].map(path => isChatDirectoryForHome(path, "/home/me", roots)))
    .toEqual([true, true, false]);
});

test("recognize legacy chats without accepting a sibling or a path escaping the root", () => {
  const root = "/home/me/.config/openchamber/chats";
  expect([root, `${root}/session-1`, `${root}-backup`, `${root}/../other`]
    .map(path => isChatDirectoryForHome(path, "/home/me"))).toEqual([true, true, false, false]);
});
