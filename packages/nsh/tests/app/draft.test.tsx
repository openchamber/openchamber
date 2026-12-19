import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

const probe = (app: App, name: string) => app.accessibility(`id:probe-${name}`)?.name;

const openDraft = (params: Record<string, string> = {}) =>
  open("./draft-app.tsx", { platform: "macos", width: 1280, height: 800, host: { params } });

describe("DraftScreen", () => {
  test("the shell's directory becomes the draft target, and the heading names its project", async () => {
    const app = await openDraft();
    await app.waitUntil(() => probe(app, "draft") === "project:p1:/work/app");
    expect(app.texts().join("")).toContain("App");
    expect(app.accessibility("id:draft-target-project")?.name).toBe("App");
  });

  test("a new directory from the shell moves the draft to that project", async () => {
    const app = await openDraft();
    await app.waitUntil(() => probe(app, "draft") === "project:p1:/work/app");
    await app.press("id:shell-site");
    await app.waitUntil(() => probe(app, "draft") === "project:p2:/work/site");
    expect(app.accessibility("id:draft-target-project")?.name).toBe("site");
    expect(probe(app, "announced")).toBe("none");
  });

  test("picking a project calls the store actions React calls and tells the shell the directory", async () => {
    const app = await openDraft();
    await app.waitUntil(() => probe(app, "draft") === "project:p1:/work/app");
    await app.press("id:draft-target-project");
    await app.waitFor("id:draft-target-project-popup");
    await app.press("id:draft-target-project-command-p2");
    await app.waitUntil(() => probe(app, "draft") === "project:p2:/work/site");
    expect(probe(app, "active")).toBe("p2");
    expect(probe(app, "announced")).toBe("/work/site");
  });

  test("the chat target leaves the heading without a project and tells the shell there is no directory", async () => {
    const app = await openDraft();
    await app.waitUntil(() => probe(app, "draft") === "project:p1:/work/app");
    await app.press("id:draft-target-project");
    await app.waitFor("id:draft-target-project-popup");
    await app.press("id:draft-target-project-command-openchamber:chats");
    await app.waitUntil(() => probe(app, "draft") === "chat:openchamber:chats:-");
    expect(probe(app, "announced")).toBe("chat");
    expect(app.count("id:draft-welcome-project")).toBe(0);
  });

  test("the chat target stays when the shell derives its directory from the draft's override", async () => {
    const app = await openDraft({ case: "derived" });
    await app.waitUntil(() => probe(app, "draft") === "project:p1:/work/app");
    await app.press("id:draft-target-project");
    await app.waitFor("id:draft-target-project-popup");
    await app.press("id:draft-target-project-command-openchamber:chats");
    await app.waitUntil(() => probe(app, "draft") === "chat:openchamber:chats:-");
    await app.wait(500);
    expect(probe(app, "draft")).toBe("chat:openchamber:chats:-");
  });

  test("the project in the heading is plain text: no button, and a press changes nothing", async () => {
    const app = await openDraft();
    await app.waitUntil(() => probe(app, "draft") === "project:p1:/work/app");
    expect(app.accessibility("id:draft-welcome-project")?.role).not.toBe("button");
    expect(app.count("id:draft-welcome-heading-button")).toBe(0);
    expect(app.count("id:draft-welcome-project")).toBe(1);
    await expect(app.press("id:draft-welcome-project")).rejects.toThrow("no pressable view matches");
    expect(probe(app, "draft")).toBe("project:p1:/work/app");
    expect(probe(app, "started")).toBe("0");
  });
});
