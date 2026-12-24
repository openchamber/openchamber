import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

const start = () => open("./chat-read-aloud-app.tsx", { platform: "macos" });
const log = (app: App) => app.texts().find((text) => text.startsWith("log:"))?.slice(5) ?? "";
const heard = (app: App, text: string) => app.waitUntil(() => log(app) === text);

describe("reading answers aloud", () => {
  test("the button reads its answer and stops it", async () => {
    const app = await start();
    await app.press("id:read-a1");
    await heard(app, "play a1: text of a1");
    await app.press("id:stop-a1");
    await heard(app, "play a1: text of a1 | stop a1");
  });

  test("leaving the chat stops the reading", async () => {
    const app = await start();
    await app.press("id:read-a1");
    await heard(app, "play a1: text of a1");
    await app.press("id:other-chat");
    await heard(app, "play a1: text of a1 | left");
  });

  test("an answer whose text arrives after the chat was left stays silent", async () => {
    const app = await start();
    await app.press("id:slow");
    await app.press("id:read-a1");
    await app.press("id:other-chat");
    await app.press("id:deliver");
    await app.wait(300);
    expect(log(app)).toBe("");
  });

  test("only an answer finished while the chat is open is read by itself", async () => {
    const app = await start();
    await app.press("id:load");
    await app.press("id:run");
    await app.wait(300);
    expect(log(app)).toBe("");
    await app.press("id:finish-a2");
    await heard(app, "play a2: text of a2");
  });

  test("opening another chat does not read its last answer", async () => {
    const app = await start();
    await app.press("id:load");
    await app.press("id:run");
    await app.press("id:other-chat");
    await app.wait(300);
    expect(log(app)).toBe("");
  });
});
