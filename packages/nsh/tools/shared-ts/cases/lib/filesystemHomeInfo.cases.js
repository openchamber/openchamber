import { expect, test } from "bun:test";
import { readFilesystemHomeInfo } from "@/lib/filesystemHomeInfo";

test("read the connected server's home and roots through the supplied transport", async () => {
  const body = { home: "/users/test", chatsRoot: "/data/chats" };
  const info = await readFilesystemHomeInfo(async (route, init) => {
    expect([route, init.method, init.headers.Accept]).toEqual(["/api/fs/home", "GET", "application/json"]);
    return { ok: true, json: async () => body };
  });
  expect(info).toEqual(body);
});
