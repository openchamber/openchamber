import { expect, open, test } from "nsh/test";
import type { App } from "nsh/test";
import { z } from "zod";

const callList = z.array(z.string());

const calls = (app: App): string[] => callList.parse(JSON.parse(app.storage().calls ?? "[]"));
const called = (app: App, entry: string) => calls(app).includes(entry);

test("the store's tab streams from the hub and its buffer reaches the viewport", async () => {
  const app = await open("./terminal-app.tsx", { platform: "ios" });
  await app.waitFor("id:terminal");
  expect(app.shows("text:Build shell")).toBe(true);
  await app.waitUntil(() => called(app, "connect:pty-1:/repo"));
  await app.waitUntil(() => app.storage().buffer === "pty-1 ready\r\n");
  await app.waitUntil(() => called(app, "list"));

  await app.press("id:emit-data");
  await app.waitUntil(() => app.storage().buffer === "pty-1 ready\r\nmore output\r\n");

  await app.press("id:bump-revision");
  await app.waitUntil(() => calls(app).filter((entry) => entry === "list").length >= 2);
});

test("quick keys and restart call the terminal API with the active session", async () => {
  const app = await open("./terminal-app.tsx", { platform: "ios" });
  await app.waitUntil(() => app.storage().buffer === "pty-1 ready\r\n");

  await app.press("id:terminal-key-esc");
  await app.waitUntil(() => called(app, `input:pty-1:${JSON.stringify("\u001b")}`));

  await app.press("id:terminal-restart");
  await app.waitUntil(() => called(app, "restart:pty-1"));
  await app.waitUntil(() => called(app, "connect:pty-2:/repo"));
  expect(called(app, "detach:pty-1")).toBe(true);
});

test("a touch tablet in the browser gets the quick keys and Paste but keeps its tabs in a row", async () => {
  const app = await open("./terminal-app.tsx", { platform: "macos", width: 1024, height: 800, host: { params: { coarse: true } } });
  await app.waitFor("id:terminal-paste");
  const header = app.layout("id:terminal-header");
  const keys = app.layout("id:terminal-quick-keys");
  expect((keys?.y ?? 0) > (header?.y ?? 0)).toBe(true);
  expect(app.count("id:terminal-tabs-strip")).toBe(1);
});

test("a wide touch screen in the browser offers Paste without the bottom keys", async () => {
  const app = await open("./terminal-app.tsx", { platform: "macos", width: 1454, height: 800, host: { params: { coarse: true } } });
  await app.waitFor("id:terminal-paste");
  expect(app.count("id:terminal-quick-keys")).toBe(0);
});

test("a fatal stream error shows the connection error and a hard restart on touch", async () => {
  const app = await open("./terminal-app.tsx", { platform: "ios" });
  await app.waitUntil(() => app.storage().buffer === "pty-1 ready\r\n");

  await app.press("id:emit-fatal");
  await app.waitFor("id:terminal-error");
  expect(app.texts().some((text) => text.includes("socket refused"))).toBe(true);
  expect(app.shows("id:terminal-hard-restart")).toBe(true);
});

test("a terminal refused by an old Bun on the server shows how to fix it", async () => {
  const app = await open("./terminal-app.tsx", { platform: "macos" });
  await app.waitUntil(() => app.storage().buffer === "pty-1 ready\r\n");
  await app.press("id:emit-outdated-bun");
  await app.waitFor("id:terminal-error");
  expect(app.texts().some((text) => text.includes("Update Bun to 1.4.4 or later"))).toBe(true);
  expect(called(app, "detach:pty-1")).toBe(false);

  await app.hover("id:terminal-tabs >> text:Build shell");
  await app.press("id:terminal-tabs >> role:button[Close tab]");
  await app.waitUntil(() => called(app, "close:pty-1"));
});

test("a new tab becomes active and asks the hub for a session at the viewport's size", async () => {
  const app = await open("./terminal-app.tsx", { platform: "ios" });
  await app.waitUntil(() => app.storage().buffer === "pty-1 ready\r\n");

  await app.press("id:terminal-tabs-sheet");
  await app.press("id:terminal-tabs-sheet-create");
  await app.waitUntil(() => calls(app).some((entry) => entry.startsWith("create:/repo:")));
  await app.waitUntil(() => called(app, "connect:pty-new:/repo"));
});

test("closing the only tab closes its hub session and tells the shell", async () => {
  const app = await open("./terminal-app.tsx", { platform: "macos" });
  await app.waitUntil(() => app.storage().buffer === "pty-1 ready\r\n");

  await app.hover("id:terminal-tabs >> text:Build shell");
  await app.press("id:terminal-tabs >> role:button[Close tab]");
  await app.waitUntil(() => called(app, "close:pty-1"));
  await app.waitUntil(() => called(app, "last-tab-closed"));
});

test("without a folder or an open session it asks for a session", async () => {
  const app = await open("./terminal-app.tsx", { platform: "macos", host: { params: { directory: "" } } });
  await app.waitFor("id:terminal-select-session");
  expect(calls(app).some((entry) => entry.startsWith("connect:"))).toBe(false);
});

test("a dev server announced in the output offers React's Open preview for that tab", async () => {
  const app = await open("./terminal-app.tsx", { platform: "macos" });
  await app.waitUntil(() => app.storage().buffer === "pty-1 ready\r\n");
  expect(app.count("id:terminal-preview")).toBe(0);
  await app.press("id:emit-preview");
  await app.waitFor("id:terminal-preview");
});

test("the close-tab shortcut closes the active terminal tab, as React's close-tab target does", async () => {
  const app = await open("./terminal-app.tsx", { platform: "macos" });
  await app.waitUntil(() => app.storage().buffer === "pty-1 ready\r\n");
  await app.press("id:close-tab-shortcut");
  await app.waitUntil(() => called(app, "close:pty-1"));
  await app.waitUntil(() => called(app, "last-tab-closed"));
});

test("a shell the server could not start says why and is asked for once", async () => {
  const app = await open("./terminal-app.tsx", { platform: "macos", host: { params: { offline: "1" } } });
  await app.waitUntil(() => app.storage().buffer === "pty-1 ready\r\n");
  await app.press("role:button[New terminal tab]");
  await app.waitFor("id:terminal-error");
  expect(app.texts()).toContain("Failed to fetch");
  await app.wait(500);
  expect(calls(app).filter((entry) => entry.startsWith("create:"))).toHaveLength(1);
  expect(app.shows("id:terminal-error")).toBe(true);
});

test("a session list that could not be read is read again", async () => {
  const app = await open("./terminal-app.tsx", { platform: "macos", host: { params: { listFails: "1" } } });
  await app.waitUntil(() => called(app, "list"));
  await app.waitUntil(() => calls(app).filter((entry) => entry === "list").length === 2);
});

test("Paste sends the clipboard to the program, marked as a paste when it asked for that", async () => {
  const app = await open("./terminal-app.tsx", { platform: "ios", clipboard: "echo hi" });
  await app.waitUntil(() => app.storage().buffer === "pty-1 ready\r\n");

  await app.press("id:terminal-paste");
  await app.waitUntil(() => called(app, `input:pty-1:${JSON.stringify("echo hi")}`));
  await app.press("id:emit-bracketed-paste");
  await app.press("id:terminal-paste");
  await app.waitUntil(() => called(app, `input:pty-1:${JSON.stringify("\u001b[200~echo hi\u001b[201~")}`));
});

test("text selected in the terminal is copied and added to the chat by the buttons and the shortcut", async () => {
  const app = await open("./terminal-app.tsx", { platform: "macos" });
  await app.waitUntil(() => app.storage().buffer === "pty-1 ready\r\n");
  await app.press("id:emit-page");
  await app.press("id:terminal-attach");
  expect(calls(app).some((entry) => entry.startsWith("attach:"))).toBe(false);

  await app.drag("id:terminal-active-screen", { x: -120, y: 40 });
  await app.press("id:terminal-copy");
  await app.waitUntil(() => app.clipboard()?.includes("word") === true);
  await app.press("id:terminal-attach");
  await app.waitUntil(() => calls(app).filter((entry) => entry === "attach:pty-1:true").length === 1);
});
