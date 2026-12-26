import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { translateUi } from "../../src/lib/i18n/ui-translate";

const INPUT = "id:composer-input";
const LOGIN = translateUi("sessionAuth.expired.sendBlocked");
const STOPPED = translateUi("spaces.draft.spaceStopped");
const START_AND_SEND = translateUi("spaces.actions.startAndSend");

const openComposer = async (params: Record<string, string>) => {
  const sent: string[] = [];
  const app = await open("./send-checks-app.tsx", {
    platform: "macos", width: 1280, height: 900, host: { params },
    modules: { "openchamber-native": { "Data.prompt": (_session: string, text: string) => { sent.push(text); } } },
  });
  await app.waitFor("id:composer-form-footer");
  return { app, sent };
};
const submit = async (app: App, text: string) => {
  await app.type(INPUT, text);
  await app.keyboard.press("enter");
};
const calls = (app: App) => (app.storage()[PROBE_KEY] ?? "").split("\n").filter((call) => ["created", "start", "taken"].includes(call));
const shows = (app: App, text: string) => app.texts().includes(text);

describe("a send the login or the space cannot take", () => {
  for (const draft of ["0", "1"]) {
    const place = draft === "1" ? "a new chat" : "a chat";

    test(`says that the login expired, keeps the text and sends nothing by itself later, in ${place}`, async () => {
      const { app, sent } = await openComposer({ login: "expired", draft });
      await submit(app, "Hello");
      await app.waitUntil(() => shows(app, LOGIN));
      expect(app.value(INPUT)).toBe("Hello");
      await app.press("id:signed-in");
      await app.wait(300);
      expect(app.value(INPUT)).toBe("Hello");
      expect([...sent, ...calls(app)]).toEqual([]);
      await submit(app, "Hello again");
      await app.waitUntil(() => sent.length === 1 || calls(app).includes("created"));
    });

    test(`offers to start a stopped space and sends once it runs, in ${place}`, async () => {
      const { app, sent } = await openComposer({ space: "exited", draft });
      await submit(app, "Hello");
      await app.waitUntil(() => shows(app, STOPPED));
      expect(app.value(INPUT)).toBe("Hello");
      expect([...sent, ...calls(app)]).toEqual([]);
      await app.press(`label:${START_AND_SEND}`);
      await app.waitUntil(() => calls(app).includes("start"));
      expect(app.value(INPUT)).toBe("Hello");
      expect(sent).toEqual([]);
      await app.press("id:started");
      await app.waitUntil(() => sent.length === 1 || calls(app).includes("created"));
    });
  }

  test("sends what the composer holds when the space runs, not what it held at the press", async () => {
    const { app, sent } = await openComposer({ space: "exited" });
    await submit(app, "Hello");
    await app.waitUntil(() => shows(app, STOPPED));
    await app.press(`label:${START_AND_SEND}`);
    await app.waitUntil(() => calls(app).includes("start"));
    await app.clear(INPUT);
    await app.type(INPUT, "Changed");
    await app.press("id:started");
    await app.waitUntil(() => sent.length === 1);
    expect(sent).toEqual(["Changed"]);
    expect(app.value(INPUT)).toBe("");
  });

  test("keeps the text when the space does not start", async () => {
    const { app, sent } = await openComposer({ space: "exited" });
    await submit(app, "Hello");
    await app.waitUntil(() => shows(app, STOPPED));
    await app.press(`label:${START_AND_SEND}`);
    await app.waitUntil(() => calls(app).includes("start"));
    await app.press("id:start-failed");
    await app.wait(300);
    expect(app.value(INPUT)).toBe("Hello");
    expect(sent).toEqual([]);
  });

  test("sends nothing with a model picked while the space started", async () => {
    const { app, sent } = await openComposer({ space: "exited" });
    await submit(app, "Hello");
    await app.waitUntil(() => shows(app, STOPPED));
    await app.press(`label:${START_AND_SEND}`);
    await app.waitUntil(() => calls(app).includes("start"));
    await app.press("id:other-model");
    await app.press("id:started");
    await app.waitUntil(() => shows(app, translateUi("spaces.draft.modelChanged")));
    expect(app.value(INPUT)).toBe("Hello");
    expect(sent).toEqual([]);
  });

  test("offers no start for a space whose container is gone", async () => {
    const { app, sent } = await openComposer({ space: "missing" });
    await submit(app, "Hello");
    await app.waitUntil(() => shows(app, translateUi("spaces.draft.spaceGone")));
    expect(app.count(`label:${START_AND_SEND}`)).toBe(0);
    expect(app.value(INPUT)).toBe("Hello");
    expect(sent).toEqual([]);
  });

  test("explains a stopped space without a model too, and only starts it", async () => {
    const { app, sent } = await openComposer({ space: "exited", model: "none" });
    await submit(app, "Hello");
    await app.waitUntil(() => shows(app, STOPPED));
    expect(app.count(`label:${START_AND_SEND}`)).toBe(0);
    await app.press(`label:${translateUi("spaces.actions.start")}`);
    await app.waitUntil(() => calls(app).includes("start"));
    await app.press("id:started");
    await app.wait(300);
    expect(app.value(INPUT)).toBe("Hello");
    expect(sent).toEqual([]);
  });

  test("a follow-up still queues with an expired login, and its Send now is refused", async () => {
    const { app, sent } = await openComposer({ login: "expired", working: "1" });
    await submit(app, "Then the tests");
    await app.waitFor("id:composer-queue-row-item-0-text");
    expect(shows(app, LOGIN)).toBe(false);
    await app.press("id:composer-queue-row-item-0-send");
    await app.waitUntil(() => shows(app, LOGIN));
    expect(app.count("id:composer-queue-row-item-0-text")).toBe(1);
    expect(calls(app)).not.toContain("taken");
    expect(sent).toEqual([]);
  });

  test("a message during a code review that steers is refused with an expired login, not queued", async () => {
    const { app, sent } = await openComposer({ login: "expired", review: "1" });
    await submit(app, "Then the tests");
    await app.waitUntil(() => shows(app, LOGIN));
    expect(app.value(INPUT)).toBe("Then the tests");
    expect(app.count("id:composer-queue-row-item-0-text")).toBe(0);
    expect(sent).toEqual([]);
  });

  test("sends the waiting messages with what was typed while the space started", async () => {
    const { app, sent } = await openComposer({ space: "exited", working: "1" });
    await submit(app, "First");
    await app.waitFor("id:composer-queue-row-item-0-text");
    await app.press("id:turn-ends");
    await submit(app, " ");
    await app.waitUntil(() => shows(app, STOPPED));
    await app.press(`label:${START_AND_SEND}`);
    await app.waitUntil(() => calls(app).includes("start"));
    await app.type(INPUT, "Second");
    await app.press("id:started");
    await app.waitUntil(() => sent.length === 1);
    expect(app.value(INPUT)).toBe("");
    expect(calls(app)).toContain("taken");
  });

  test("a refused starter leaves only what was typed, however often it is pressed", async () => {
    const { app, sent } = await openComposer({ login: "expired" });
    await app.type(INPUT, "Typed");
    await app.press("id:starter");
    await app.waitUntil(() => shows(app, LOGIN));
    expect(app.value(INPUT)).toBe("Typed");
    await app.press("id:signed-in");
    await app.press("id:starter");
    await app.waitUntil(() => sent.length === 1);
    expect(sent).toEqual(["Look around\nTyped"]);
  });

  test("a starter in a stopped space without a model says that the space is stopped", async () => {
    const { app } = await openComposer({ space: "exited", model: "none" });
    await app.press("id:starter");
    await app.waitUntil(() => shows(app, STOPPED));
    expect(app.value(INPUT)).toBe("");
  });
});

test("an extension's command on the phone goes to the extension, not to the model", async () => {
  const sent: string[] = [];
  const app = await open("./send-checks-app.tsx", {
    platform: "ios", width: 390, height: 844, host: { params: { extension: "1" } },
    modules: { "openchamber-native": { "Data.prompt": (_session: string, text: string) => { sent.push(text); } } },
  });
  await app.waitFor("text:Plan, build, or ask");
  await app.press("text:Plan, build, or ask");
  await app.waitFor(INPUT);
  await app.type(INPUT, "/mate 12");
  await app.press(`label:${translateUi("chat.chatInput.actions.sendMessageAria")}`);
  await app.waitUntil(() => (app.storage()[PROBE_KEY] ?? "").includes("resolving:mate"));
  expect(sent).toEqual([]);
});
