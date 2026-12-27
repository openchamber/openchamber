import { describe, expect, open, test } from "nsh/test";

const start = () => open("./opencode-defaults-app.tsx", { platform: "macos", width: 600, height: 400 });
const GONE = "model gone-provider/gone-model";
const DEFAULT = "model chats-provider/second-model";

describe("OpenCode's default model of a folder that is not open", () => {
  test("is known once the folder's catalog loads, before a chat opens there", async () => {
    const app = await start();
    await app.press("id:load");
    await app.waitUntil(() => app.texts().includes(DEFAULT));
    expect(app.texts()).toContain("reads /work/chats:answered");
  });

  test("is read when the server returns if the catalog came while it was away", async () => {
    const app = await start();
    await app.press("id:leave");
    await app.press("id:load");
    await app.waitUntil(() => app.texts().includes(GONE));
    expect(app.texts()).toContain("reads ");
    await app.press("id:return");
    await app.waitUntil(() => app.texts().includes(DEFAULT));
  });

  test("is read again when the connection broke during the read", async () => {
    const app = await start();
    await app.press("id:drop");
    await app.press("id:load");
    await app.waitUntil(() => app.texts().includes("reads /work/chats:refused"));
    expect(app.texts()).toContain(GONE);
    await app.press("id:leave");
    await app.press("id:return");
    await app.waitUntil(() => app.texts().includes(DEFAULT));
  });
});
