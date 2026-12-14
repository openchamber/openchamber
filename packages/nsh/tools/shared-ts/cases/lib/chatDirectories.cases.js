import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { opencodeClient } from "@/lib/opencode/client";
import { getRuntimeKey, switchRuntimeEndpoint } from "@/lib/runtime-switch";
import { captureChatDirectoryCleanup, deleteChatDirectory, ensureChatsRootDirectory, getChatsRootFromDirectory, isChatDirectoryPath } from "@/lib/chatDirectories";

// The deletion cases of lib/chatDirectories.test.ts, recording each request's
// path and body. packages/ui's runtime switch makes the request
// URL absolute and NSH sends a same-origin path that the host fetch carries
// over the Routes bridge, so the path is read against a base. The credential
// is not recorded: in NSH the native connection adds it (README).

let runtime = 0;
const nextRuntime = () => switchRuntimeEndpoint({ apiBaseUrl: "https://chats.test", runtimeKey: `chat-cases-${++runtime}` });
let home;
let request;
const deletes = () => request.mock.calls
  .filter(([input]) => String(input).includes("/fs/delete"))
  .map(([input, init]) => [
    new URL(String(input), "https://base.invalid").pathname,
    init?.method,
    typeof init?.body === "string" ? JSON.parse(init.body) : null,
  ]);

beforeEach(() => {
  nextRuntime();
  home = spyOn(opencodeClient, "getFilesystemHomeInfo").mockResolvedValue({ home: "/home/user", chatsRoot: "/srv/chats" });
  request = spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}"));
});
afterEach(() => { home.mockRestore(); request.mockRestore(); });

describe("lib/chatDirectories deletion", () => {
  for (const mode of ["current", "captured"]) {
    test(`deletes descendants of the roots only, on the ${mode} runtime`, async () => {
      const deleteDirectory = mode === "captured" ? await captureChatDirectoryCleanup(getRuntimeKey()) : deleteChatDirectory;
      for (const path of ["/srv/chats", "/home/user/.config/openchamber/chats", "/work/backup/.config/openchamber/chats/project", "/srv/chats/../project", "/srv/chats-other/x"]) {
        await deleteDirectory(path);
      }
      expect(deletes());
      await deleteDirectory("/srv/chats/day/session-a");
      await deleteDirectory("/home/user/.config/openchamber/chats/day/session-b");
      expect(deletes());
    });
  }

  test("server-confirmed aliases count for deletion but keep the folder scope", async () => {
    home.mockResolvedValue({
      home: "/Users/tester", chatsRoot: "/srv/chat-alias",
      canonicalChatsRoot: "/storage/Chats",
      canonicalLegacyChatsRoot: "/Users/Tester/.config/openchamber/chats",
    });
    await ensureChatsRootDirectory();
    expect([
      getChatsRootFromDirectory("/storage/Chats/day/session-a"),
      getChatsRootFromDirectory("/Users/Tester/.config/openchamber/chats/day/session-a"),
      isChatDirectoryPath("/storage/chats/project"),
      isChatDirectoryPath("/storage/Chats-other/project"),
    ]);
    for (const root of ["/srv/chat-alias", "/storage/Chats", "/Users/tester/.config/openchamber/chats", "/Users/Tester/.config/openchamber/chats"]) {
      await deleteChatDirectory(root);
    }
    expect(deletes());
    await deleteChatDirectory("/storage/Chats/day/session-a");
    expect(deletes());
  });

  test("a captured cleanup deletes only beneath its root", async () => {
    switchRuntimeEndpoint({ apiBaseUrl: "https://old.test", clientToken: "old-runtime" });
    const cleanup = await captureChatDirectoryCleanup(getRuntimeKey());
    switchRuntimeEndpoint({ apiBaseUrl: "https://new.test", clientToken: "new-runtime" });
    await cleanup("/srv/chats/day/session-a");
    for (const path of ["/srv/chats", "/srv/chats-other/session-a", "/srv/chats/../project"]) {
      await cleanup(path);
    }
    expect(deletes());
  });
});
