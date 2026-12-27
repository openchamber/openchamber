import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { t } from "../../src/lib/i18n";

const INPUT = "id:composer-input";
const SEND = "label:Send message";

const openComposer = async (params: Record<string, string> = {}, refuse: (text: string) => boolean = () => false) => {
  const sent: string[] = [];
  const models: (string | null)[] = [];
  const app = await open("./composer-queue-app.tsx", {
    platform: "macos", width: 1280, height: 900, host: { params },
    modules: { "openchamber-native": { "Data.prompt": (_session: string, text: string, _files: object[], _agent: string | null, model: string | null) => {
      sent.push(text);
      models.push(model);
      if (refuse(text)) throw new Error("The model is not allowed");
    } } },
  });
  await app.waitFor("id:composer-form-footer");
  return { app, sent, models };
};

const submit = async (app: App, text: string) => {
  await app.type(INPUT, text);
  await app.keyboard.press("enter");
};

const calls = (app: App, prefix: string): string[] => (app.storage()[PROBE_KEY] ?? "").split("\n").filter((call) => call.startsWith(prefix));
const shows = (app: App, text: string) => app.texts().some((shown) => shown.includes(text));
const rowOf = async (app: App, index: number, part: string) => {
  await app.waitFor(`id:composer-queue-row-item-${index}-${part}`);
  return `id:composer-queue-row-item-${index}-${part}`;
};

describe("a message written while the session works", () => {
  test("waits in the queue, with its comment, and the composer empties", async () => {
    const { app, sent } = await openComposer();
    await app.press("id:add-comment");
    await submit(app, "Then the tests");
    await app.waitFor(await rowOf(app, 0, "text"));
    expect(app.value(INPUT)).toBe("");
    expect(calls(app, "queued:")).toEqual(["queued:Then the tests:1:0:session"]);
    expect(app.texts()).toContain("comments 0");
    expect(sent).toEqual([]);
  });

  test("steers the turn instead when the setting says so", async () => {
    const { app, sent } = await openComposer({ followUp: "steer" });
    await app.type(INPUT, "Wait, use tabs");
    await app.waitFor(SEND);
    await app.keyboard.press("enter");
    await app.waitUntil(() => sent.length === 1);
    expect(calls(app, "delivery:")).toEqual(["delivery:steer:Wait, use tabs"]);
    expect(calls(app, "queued:")).toEqual([]);
  });

  test("goes out at once on mod+enter, with what waited before it", async () => {
    const { app, sent } = await openComposer();
    await submit(app, "First");
    await rowOf(app, 0, "text");
    await app.type(INPUT, "Now");
    await app.keyboard.press("mod+enter");
    await app.waitUntil(() => sent.length === 1);
    expect(sent).toEqual(["First\n\nNow"]);
    expect(calls(app, "delivery:")).toEqual([]);
  });

  test("comes back to the composer when the queue refuses it", async () => {
    const { app } = await openComposer();
    await app.press("id:add-comment");
    await app.press("id:refuse-queue");
    await submit(app, "Keep me");
    await app.waitUntil(() => app.value(INPUT) === "Keep me");
    await app.waitUntil(() => shows(app, t("chat.queuedMessage.toast.queueFailed")));
    expect(app.texts()).toContain("comments 1");
    expect(calls(app, "queued:")).toEqual([]);
  });

  test("leaves the queue for the composer on Edit, under what is typed there, with its comment", async () => {
    const { app } = await openComposer();
    await app.press("id:add-comment");
    await submit(app, "Fix the header");
    const edit = await rowOf(app, 0, "edit");
    await app.type(INPUT, "Typed since");
    await app.press(edit);
    await app.waitUntil(() => app.value(INPUT) === "Typed since\n\nFix the header");
    await app.waitUntil(() => app.texts().includes("comments 1"));
    expect(app.count("id:composer-queue")).toBe(0);
  });

  test("leaves the queue into the running turn on Send now, and what is typed stays", async () => {
    const { app, sent } = await openComposer();
    await submit(app, "First");
    await rowOf(app, 0, "send");
    await submit(app, "Second");
    await app.waitUntil(() => shows(app, `${t("chat.queuedMessage.title")} 2`));
    if (app.count("id:composer-queue-row-item-1-send") === 0) await app.press("id:composer-queue-header");
    await app.type(INPUT, "Still writing");
    await app.press(await rowOf(app, 1, "send"));
    await app.waitUntil(() => sent.length === 1);
    expect(calls(app, "delivery:")).toEqual(["delivery:steer:Second"]);
    expect(app.value(INPUT)).toBe("Still writing");
    await rowOf(app, 0, "text");
  });

  test("returns to the composer when Send now fails", async () => {
    const { app, sent } = await openComposer({}, () => true);
    await app.press("id:add-comment");
    await submit(app, "Not allowed");
    await app.press(await rowOf(app, 0, "send"));
    await app.waitUntil(() => sent.length === 1 && app.value(INPUT) === "Not allowed");
    await app.waitUntil(() => app.texts().includes("comments 1"));
    expect(app.count("id:composer-queue")).toBe(0);
  });

  test("is gone from the queue on Remove", async () => {
    const { app, sent } = await openComposer();
    await submit(app, "Never mind");
    await app.press(await rowOf(app, 0, "remove"));
    await app.waitUntil(() => app.count("id:composer-queue") === 0);
    expect(app.value(INPUT)).toBe("");
    expect(sent).toEqual([]);
  });
});

describe("a queue left waiting in an idle session", () => {
  test("goes out together with the next message, oldest first", async () => {
    const { app, sent } = await openComposer();
    await submit(app, "First");
    await rowOf(app, 0, "text");
    await app.press("id:turn-ends");
    await submit(app, "Second");
    await app.waitUntil(() => sent.length === 1);
    expect(sent).toEqual(["First\n\nSecond"]);
    await app.waitUntil(() => app.count("id:composer-queue") === 0);
  });

  test("goes out from an empty composer", async () => {
    const { app, sent } = await openComposer();
    await submit(app, "Only this");
    await rowOf(app, 0, "text");
    await app.press("id:turn-ends");
    await app.waitFor(SEND);
    await app.waitUntil(() => app.enabled(SEND));
    await app.press(SEND);
    await app.waitUntil(() => sent.length === 1);
    expect(sent).toEqual(["Only this"]);
  });
});

describe("Stop", () => {
  test("takes back a prompt nothing answered yet", async () => {
    const { app, sent } = await openComposer({ idle: "1" });
    await submit(app, "Too early");
    await app.waitUntil(() => sent.length === 1);
    await app.press("id:turn-starts");
    await app.press("label:" + t("chat.chatInput.actions.stopGeneratingAria"));
    await app.waitUntil(() => calls(app, "interrupt:").length === 1);
    expect(calls(app, "interrupt:")).toEqual(["interrupt:ses_1:resume"]);
    await app.press("id:turn-ends");
    await app.waitUntil(() => app.value(INPUT) === "Too early");
    expect(calls(app, "stage-revert:")).toHaveLength(1);
    expect(calls(app, "commit-revert:")).toHaveLength(1);
  });

  test("keeps what is typed while the prompt is on its way back", async () => {
    const { app, sent } = await openComposer({ idle: "1" });
    await submit(app, "Too early");
    await app.waitUntil(() => sent.length === 1);
    await app.press("id:hold-revert");
    await app.press("id:turn-starts");
    await app.press("label:" + t("chat.chatInput.actions.stopGeneratingAria"));
    await app.press("id:turn-ends");
    await app.waitUntil(() => calls(app, "stage-revert:").length === 1);
    await app.type(INPUT, "Next");
    await app.press("id:release-revert");
    await app.waitUntil(() => app.value(INPUT) === "Next\n\nToo early");
  });

  test("leaves the prompt in the chat when something was typed before the turn ended", async () => {
    const { app, sent } = await openComposer({ idle: "1" });
    await submit(app, "Started");
    await app.waitUntil(() => sent.length === 1);
    await app.press("id:turn-starts");
    await app.press("label:" + t("chat.chatInput.actions.stopGeneratingAria"));
    await app.waitUntil(() => calls(app, "interrupt:").length === 1);
    await app.type(INPUT, "Next");
    await app.press("id:turn-ends");
    await app.wait(400);
    expect(app.value(INPUT)).toBe("Next");
    expect(calls(app, "stage-revert:")).toEqual([]);
  });
});

describe("what the chat waits on", () => {
  test("stands above the composer in React's order, and an open list stays open when a message is queued", async () => {
    const { app } = await openComposer({ waits: "1" });
    const strips = ["composer-auto-review", "composer-pr-watch", "composer-extension-wait"];
    for (const id of strips) await app.waitFor(`id:${id}`);
    const tops = strips.map((id) => app.layout(`id:${id}`)?.y ?? Number.NaN);
    expect(tops).toEqual([...tops].sort((a, b) => a - b));
    expect(tops[2]).toBeLessThan(app.layout(INPUT)?.y ?? Number.NaN);
    expect(shows(app, "Waiting on pull request #7")).toBe(true);
    await app.press("id:composer-extension-wait-toggle");
    await app.waitFor("id:composer-extension-wait-list");
    await submit(app, "Then the tests");
    await app.waitFor(await rowOf(app, 0, "text"));
    expect(shows(app, "Waiting on Smoke test")).toBe(true);
  });

  test("a message sent during a code review loop waits in the queue, even in an idle chat that steers", async () => {
    const { app, sent } = await openComposer({ waits: "1", idle: "1", followUp: "steer" });
    await app.waitFor("id:composer-auto-review");
    await submit(app, "Then the tests");
    await app.waitFor(await rowOf(app, 0, "text"));
    expect(sent).toEqual([]);
  });
});

describe("Return without a loaded model list", () => {
  test("sends while the list loads", async () => {
    const { app, sent } = await openComposer({ idle: "1", models: "loading" });
    await submit(app, "Do not wait");
    await app.waitUntil(() => sent.length === 1);
    expect(sent).toEqual(["Do not wait"]);
    expect(app.value(INPUT)).toBe("");
    expect(shows(app, t("chat.chatInput.toast.noModelSelected"))).toBe(false);
  });

  test("sends this chat's own pick while the list reloads behind another chat's model", async () => {
    const { app, sent, models } = await openComposer({ idle: "1" });
    await app.press("id:pick-then-reload");
    await submit(app, "With my model");
    await app.waitUntil(() => sent.length === 1);
    expect(models).toEqual(["live-provider/live-model"]);
  });

  test("answers with the shown model when the chat's own has left the catalog", async () => {
    const { app, sent, models } = await openComposer({ idle: "1", recorded: "live-provider/retired-model" });
    await submit(app, "Still there?");
    await app.waitUntil(() => sent.length === 1);
    expect(models).toEqual(["live-provider/live-model"]);
  });

  test("keeps the chat's own model while the catalog has it", async () => {
    const { app, sent, models } = await openComposer({ idle: "1", recorded: "live-provider/live-model" });
    await submit(app, "Carry on");
    await app.waitUntil(() => sent.length === 1);
    expect(models).toEqual([null]);
  });

  test("says that no model is selected and keeps the text", async () => {
    const { app, sent } = await openComposer({ idle: "1", models: "none" });
    await submit(app, "Keep me");
    await app.waitUntil(() => shows(app, t("chat.chatInput.toast.noModelSelected")));
    expect(app.value(INPUT)).toBe("Keep me");
    expect(sent).toEqual([]);
  });

  test("gives the text back with a reason when a working session has no model to queue for", async () => {
    const { app, sent } = await openComposer({ models: "none" });
    await submit(app, "Then the tests");
    await app.waitUntil(() => shows(app, t("chat.queuedMessage.toast.queueFailed")));
    await app.waitUntil(() => app.value(INPUT) === "Then the tests");
    expect(sent).toEqual([]);
  });
});
