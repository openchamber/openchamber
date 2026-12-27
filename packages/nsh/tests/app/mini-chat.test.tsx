import { describe, expect, open, test } from "nsh/test";

import { probeCount } from "../helpers/open-unit";

const openMiniChat = (scenario: string, platform: "macos" | "windows" = "macos") =>
  open("./mini-chat-app.tsx", { platform, width: 480, height: 640, host: { params: { case: scenario } } });

describe("the mini chat screen", () => {
  test("the header shows the session, its project and branch over the session's transcript", async () => {
    const app = await openMiniChat("session");
    await app.waitUntil(() => app.texts().includes("Fake Model"), { timeout: 5000 });
    expect(app.texts()).toContain("2.1s");
    expect(probeCount(app, "data.openSession:child")).toBe(1);
    expect(app.count("id:transcript")).toBe(1);
    expect(app.texts()).toContain("Child session");
    expect(app.texts()).toContain("Seeded project");
    expect(app.texts()).toContain("feature/mini");
    for (const label of ["Seeded project", "feature/mini"]) expect(app.spanStyle(`text:${label}`).fontSize).toBe(10.5);
    expect(app.count("id:mini-unavailable")).toBe(0);
  });

  test("the composer slot sends to the shown session", async () => {
    const app = await openMiniChat("session");
    await app.waitFor("id:fake-composer");
    expect(app.texts()).toContain("Send to child");
    await app.press("id:fake-composer");
    await app.waitUntil(() => probeCount(app, "source.send:child:hello") === 1);
  });

  test("an answer's More menu has no Save as plan", async () => {
    const app = await openMiniChat("session");
    await app.waitUntil(() => app.texts().includes("Fake Model"), { timeout: 5000 });
    await app.hover("id:transcript-row-t:m2:text:0");
    await app.press("id:transcript-row-f:m2 >> label:More actions");
    await app.waitFor("text:Copy link");
    expect(app.count("text:Save as plan")).toBe(0);
  });

  test("a subagent session has no composer while prompting subagents is off", async () => {
    const app = await openMiniChat("read-only");
    await app.waitUntil(() => app.texts().includes("Subagent sessions cannot be prompted."));
    expect(app.count("id:fake-composer")).toBe(0);
  });

  test("returning to the parent opens it in the mini chat itself", async () => {
    const app = await openMiniChat("session");
    await app.waitFor("id:mini-chat-parent");
    await app.press("id:mini-chat-parent");
    await app.waitUntil(() => probeCount(app, "data.openSession:parent") === 1);
    await app.waitUntil(() => app.texts().includes("Parent session"));
  });

  test("pin and open-in-main call the window actions", async () => {
    const app = await openMiniChat("session");
    await app.waitFor("id:mini-layout-pin");
    await app.press("id:mini-layout-pin");
    await app.waitUntil(() => probeCount(app, "window.pinned:false") === 1);
    await app.press("id:mini-layout-main");
    await app.waitUntil(() => probeCount(app, "window.focusMain:child:/work/app") === 1);
    await app.waitUntil(() => probeCount(app, "window.close") === 1);
  });

  test("a window without a system frame draws its own window buttons", async () => {
    const windows = await openMiniChat("session", "windows");
    await windows.waitFor("id:mini-layout-main");
    for (const label of ["Minimize window", "Maximize window", "Close window"]) expect(windows.count(`label:${label}`)).toBe(1);
    const mac = await openMiniChat("session");
    await mac.waitFor("id:mini-layout-main");
    expect(mac.count("label:Close window")).toBe(0);
  });

  test("the chat sits in the layout's body under the header", async () => {
    const app = await openMiniChat("session");
    await app.waitFor("id:mini-chat");
    const header = app.layout("id:mini-layout-header");
    const chat = app.layout("id:mini-chat");
    if (!header || !chat) throw new Error("header or chat missing");
    expect(Math.abs(chat.y - (header.y + header.height)) <= 1).toBe(true);
  });

  test("the switcher lists the recent sessions and a pick opens in the mini window only", async () => {
    const app = await openMiniChat("session");
    await app.waitFor("id:mini-layout-switch-session");
    await app.press("id:mini-layout-switch-session");
    await app.waitFor("id:mini-layout-switcher-other");
    expect(app.count("id:mini-layout-switcher-empty")).toBe(0);
    await app.press("id:mini-layout-switcher-other");
    await app.waitUntil(() => probeCount(app, "data.openSession:other") === 1);
    await app.waitFor("id:mini-layout-switcher-other", { state: "gone" });
    await app.waitUntil(() => app.texts().includes("Other session"));
  });

  test("without a chat it opens a new one in Chats, and the chat that starts takes its place", async () => {
    const app = await openMiniChat("draft");
    await app.waitFor("id:fake-draft-composer");
    expect(app.texts()).toContain("Draft in chat");
    expect(app.texts()).not.toContain("Seeded project");
    expect(app.count("id:mini-chat")).toBe(0);
    await app.press("id:mini-layout-main");
    await app.waitUntil(() => probeCount(app, "window.focusMain:draft::null") === 1);
    await app.press("id:fake-draft-composer");
    await app.waitFor("id:mini-chat");
    expect(probeCount(app, "data.openSession:child")).toBe(1);
    expect(app.texts()).toContain("Child session");
    expect(app.count("id:fake-draft-composer")).toBe(0);
  });

  test("a new chat for a project names it and goes to the main window with it", async () => {
    const app = await openMiniChat("project-draft");
    await app.waitFor("id:fake-draft-composer");
    expect(app.texts()).toContain("Seeded project");
    await app.press("id:mini-layout-main");
    await app.waitUntil(() => probeCount(app, "window.focusMain:draft:/work/app:p1") === 1);
  });

  test("a session nothing lists turns unavailable after five seconds", async () => {
    const app = await openMiniChat("missing");
    expect(app.count("id:mini-unavailable")).toBe(0);
    await app.waitFor("id:mini-unavailable", { timeout: 8000 });
    expect(app.count("id:mini-chat")).toBe(0);
  });
});
