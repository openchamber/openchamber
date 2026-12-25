import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { t } from "../../src/lib/i18n";

const INPUT = "id:composer-input";
const SEND = "label:Send message";
const PANEL = "id:btw-panel";

type Prompt = { session: string; text: string };

const probeCalls = (app: App): string[] => (app.storage()[PROBE_KEY] ?? "").split("\n").filter(Boolean);

const openComposer = async (prompts: Prompt[] = [], follows: string[] = []) => {
  const app = await open("./composer-btw-app.tsx", {
    platform: "macos",
    width: 1280,
    height: 800,
    modules: {
      "openchamber-native": {
        "Data.prompt": (session: string, text: string) => {
          prompts.push({ session, text });
        },
        "Data.followSide": (id: string) => {
          follows.push(id);
        },
      },
    },
  });
  await app.waitFor(INPUT);
  return app;
};

const sendText = async (app: App, text: string) => {
  await app.type(INPUT, text);
  await app.waitUntil(() => app.enabled(SEND));
  await app.press(SEND);
};

describe("/btw in the live composer", () => {
  test("/btw opens an empty btw question over the composer and sends nothing to the session", async () => {
    const prompts: Prompt[] = [];
    const app = await openComposer(prompts);
    await sendText(app, "/btw");

    await app.waitFor(PANEL);
    expect(app.texts()).toContain(t("chat.btw.draftHint"));
    expect(app.texts()).toContain("panel pending=true collapsed=false creating=false");
    expect(prompts).toEqual([]);
  });

  test("/btw <question> still starts while an earlier message is on its way", async () => {
    const prompts: Prompt[] = [];
    const app = await openComposer(prompts);
    await app.press("id:hold-prompt");
    await sendText(app, "a long task");
    await app.waitUntil(() => app.texts().includes("pending a long task") && app.value(INPUT) === "");

    await app.type(INPUT, "quick question");
    expect(app.enabled(SEND)).toBe(true);
    await app.clear(INPUT);

    await app.type(INPUT, "/btw is it done?");
    await app.keyboard.press("enter");
    await app.waitUntil(() => probeCalls(app).includes("start:ses_parent:is it done?:/work/app"));
    expect(prompts).toEqual([]);
  });

  test("picking /btw in the command picker opens the btw question the same way", async () => {
    const prompts: Prompt[] = [];
    const app = await openComposer(prompts);
    await app.type(INPUT, "/b");
    await app.waitFor("text:/btw");
    await app.press("text:/btw");

    await app.waitFor(PANEL);
    expect(app.texts()).toContain(t("chat.btw.draftHint"));
    expect(app.count("text:/btw")).toBe(0);
    expect(prompts).toEqual([]);
  });

  test("Escape on an unsent btw question drops it and gives the composer back", async () => {
    const app = await openComposer();
    await sendText(app, "/btw");
    await app.waitFor(PANEL);
    await app.type(INPUT, "never sent");

    await app.keyboard.press("escape");
    await app.waitUntil(() => app.count(PANEL) === 0);
    expect(app.texts()).toContain("panel none");

    await sendText(app, "/btw");
    await app.waitFor(PANEL);
    expect(app.value(INPUT)).toBe("");
  });

  test("/btw with a question starts the fork with it, then the panel follows the fork; collapse, Escape and expand work as React's", async () => {
    const prompts: Prompt[] = [];
    const follows: string[] = [];
    const app = await openComposer(prompts, follows);
    await sendText(app, "/btw why is the build slow?");

    await app.waitUntil(() => probeCalls(app).includes("start:ses_parent:why is the build slow?:/work/app"));
    await app.waitFor("id:btw-panel-toggle");
    expect(prompts).toEqual([]);
    await app.waitUntil(() => follows.includes("ses_fork"));
    expect(app.shows("id:btw-panel-promote")).toBe(true);
    expect(app.shows("id:btw-panel-destroy")).toBe(true);

    await app.press("id:btw-panel-toggle");
    await app.waitUntil(() => app.texts().includes("panel pending=false collapsed=true creating=false"));
    expect(app.accessibility("id:btw-panel-toggle")?.name).toBe(t("chat.btw.expandAria"));

    await app.press("id:btw-panel-toggle");
    await app.waitUntil(() => app.texts().includes("panel pending=false collapsed=false creating=false"));
    expect(app.accessibility("id:btw-panel-toggle")?.name).toBe(t("chat.btw.collapseAria"));

    await app.keyboard.press("escape");
    await app.waitUntil(() => app.texts().includes("panel pending=false collapsed=true creating=false"));
    expect(app.shows(PANEL)).toBe(true);
  });

  test("the pending question's permission mode is the one its fork starts in", async () => {
    const app = await openComposer();
    await sendText(app, "/btw");
    await app.waitFor(PANEL);
    await app.press("id:pending-auto");
    await sendText(app, "in auto?");
    await app.waitUntil(() => probeCalls(app).includes("start-mode:auto"));
  });

  test("a message in an open btw goes into the fork with the boundary note, not into the session", async () => {
    const prompts: Prompt[] = [];
    const app = await openComposer(prompts);
    await sendText(app, "/btw first");
    await app.waitFor("id:btw-panel-toggle");

    await sendText(app, "and a follow-up");
    await app.waitUntil(() => probeCalls(app).includes("send-into:ses_fork:and a follow-up:1"));
    expect(prompts).toEqual([]);
  });

  test("in a running btw, ArrowUp walks the fork's history, which records the btw composer's sends, never the parent's", async () => {
    const app = await openComposer();
    await app.type(INPUT, "");
    await app.keyboard.press("up");
    await app.waitUntil(() => app.value(INPUT) === "Parent prompt");
    await app.clear(INPUT);

    await sendText(app, "/btw first");
    await app.waitFor("id:btw-panel-toggle");
    await sendText(app, "and a follow-up");
    await app.waitUntil(() => app.texts().includes("fork history and a follow-up"));

    await app.type(INPUT, "");
    await app.keyboard.press("up");
    await app.waitUntil(() => app.value(INPUT) === "and a follow-up");
    await app.keyboard.press("up");
    await app.wait(200);
    expect(app.value(INPUT)).toBe("and a follow-up");
  });

  test("the question that starts a fork is not recorded, as React's startBtwSession records none", async () => {
    const app = await openComposer();
    await sendText(app, "/btw first");
    await app.waitFor("id:btw-panel-toggle");
    await app.wait(200);
    expect(app.texts().some((text) => text.startsWith("fork history") && !text.includes("first"))).toBe(true);
  });

  test("a fork that fails to start puts the question back in the btw composer with its comments", async () => {
    const app = await openComposer();
    await app.press("id:fail-start");
    await app.press("id:comment-question");
    await sendText(app, "/btw will it fail?");

    await app.waitUntil(() => app.texts().includes(t("chat.btw.draftHint")) && app.texts().includes("panel pending=true collapsed=false creating=false"));
    await app.waitUntil(() => app.value(INPUT) === "will it fail?");
    expect(app.texts()).toContain("question comments 1");
    expect(app.count("id:btw-panel-toggle")).toBe(0);
  });

  test("promote and destroy hand the fork to their actions", async () => {
    const app = await openComposer();
    await sendText(app, "/btw keep me");
    await app.waitFor("id:btw-panel-promote");
    await app.press("id:btw-panel-promote");
    await app.waitUntil(() => probeCalls(app).includes("promote:ses_parent:ses_fork"));

    await sendText(app, "/btw drop me");
    await app.waitFor("id:btw-panel-destroy");
    await app.press("id:btw-panel-destroy");
    await app.waitUntil(() => probeCalls(app).includes("destroy:ses_parent:ses_fork"));
  });

  test("Ask about a selection opens the btw question with the quote in its composer", async () => {
    const app = await openComposer();
    await app.press("id:ask-selection");
    await app.waitFor(PANEL);
    await app.waitUntil(() => app.texts().includes("panel pending=true collapsed=false creating=false"));
    await app.waitUntil(() => app.value(INPUT).includes("> quoted line"));
  });
});
