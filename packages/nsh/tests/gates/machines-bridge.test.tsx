import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

const A = "0123456789ab";
const B = "abcdef012345";

const openApp = () => open("./machines-bridge-app.tsx", { platform: "macos", width: 900, height: 1400 });

const text = (app: App, id: string) => app.accessibility(`id:${id}`)?.name ?? "";

async function press(app: App, ...ids: string[]) {
  for (const id of ids) {
    await app.press(`id:${id}`);
    await app.wait(20);
  }
}

describe("the native machine feed reaches packages/ui's nodes store", () => {
  test("nothing applies before the window's runtime is the feed's server, then the whole feed replays", async () => {
    const app = await openApp();
    await press(app, "global");
    expect(text(app, "nodes")).toBe("");
    await press(app, "runtime-hub");
    expect(text(app, "nodes")).toBe(`${A}:${A}:online:complete,${B}:${B}:online:complete`);
    expect(text(app, "refreshes")).toBe("0");
  });

  test("a window on another runtime applies nothing", async () => {
    const app = await openApp();
    await press(app, "runtime-other", "global");
    expect(text(app, "nodes")).toBe("");
  });

  test("a note repeated after a late global keeps its machine off line", async () => {
    const app = await openApp();
    await press(app, "runtime-hub", "global", "late-global-with-newer-note");
    expect(text(app, "nodes")).toBe(`${A}:${A}:unreachable:stale,${B}:${B}:online:complete`);
  });

  test("a head replaces its own machine and nothing else", async () => {
    const app = await openApp();
    await press(app, "runtime-hub", "global", "head-b");
    expect(text(app, "nodes")).toBe(`${A}:${A}:online:complete,${B}:renamed:needs_update:complete`);
    await press(app, "head-wrong-id");
    expect(text(app, "nodes")).toBe(`${A}:${A}:online:complete,${B}:renamed:needs_update:complete`);
  });

  test("a machine whose list changed has its chats read again, once per change", async () => {
    const app = await openApp();
    await press(app, "global", "head-b");
    expect(text(app, "chat-reads")).toBe("");
    await press(app, "runtime-hub");
    expect(text(app, "chat-reads")).toBe(B);
    await press(app, "connected-a", "head-b");
    expect(text(app, "chat-reads")).toBe(`${B},${B}`);
  });

  test("a full read that finds a machine's list complete reads its chats, since the event may have come too early", async () => {
    const app = await openApp();
    await press(app, "runtime-hub", "global-b-unread");
    expect(text(app, "chat-reads")).toBe("");
    await press(app, "global");
    expect(text(app, "chat-reads")).toBe(B);
    await press(app, "global");
    expect(text(app, "chat-reads")).toBe(B);
  });

  test("its chats are read even while the bridge waits for a full read", async () => {
    const app = await openApp();
    await press(app, "runtime-hub", "global", "runtime-other", "runtime-hub-again", "head-b");
    expect(text(app, "refreshes")).toBe("1");
    expect(text(app, "chat-reads")).toBe(B);
  });

  test("a hole in the sequence drops the tail and waits for a full read", async () => {
    const app = await openApp();
    await press(app, "runtime-hub", "global", "gap-then-tail");
    expect(text(app, "nodes")).toBe(`${A}:${A}:online:complete,${B}:${B}:online:complete`);
    expect(text(app, "refreshes")).toBe("1");
    await press(app, "full-read");
    expect(text(app, "nodes")).toBe(`${A}:full:online:complete`);
  });

  test("a full read that fails asks again at the next update instead of waiting for good", async () => {
    const app = await openApp();
    await press(app, "runtime-hub", "global", "gap-then-tail", "full-read-failed");
    expect(text(app, "refreshes")).toBe("1");
    await press(app, "connected-a");
    expect(text(app, "refreshes")).toBe("2");
    await press(app, "full-read");
    expect(text(app, "nodes")).toBe(`${A}:full:online:complete`);
  });

  test("a completed full read evicted by 64 updates is requested again", async () => {
    const app = await openApp();
    await press(app, "runtime-hub", "global", "gap-then-tail", "overflow-full-read");
    expect(text(app, "refreshes")).toBe("2");
    expect(text(app, "nodes")).toBe(`${A}:${A}:online:complete,${B}:${B}:online:complete`);
    await press(app, "full-read");
    expect(text(app, "nodes")).toBe(`${A}:full:online:complete`);
  });

  test("a later full read in the same update as a failed one is applied", async () => {
    const app = await openApp();
    await press(app, "runtime-hub", "global", "gap-then-tail", "failed-then-full-read");
    expect(text(app, "nodes")).toBe(`${B}:reconnected:online:complete`);
    expect(text(app, "refreshes")).toBe("1");
  });

  test("switching the runtime away and back waits for a full read", async () => {
    const app = await openApp();
    await press(app, "runtime-hub", "global", "runtime-other", "runtime-hub-again", "connected-a");
    expect(text(app, "refreshes")).toBe("1");
    expect(text(app, "nodes")).toBe(`${A}:${A}:online:complete,${B}:${B}:online:complete`);
    await press(app, "full-read");
    expect(text(app, "nodes")).toBe(`${A}:full:online:complete`);
  });
});
