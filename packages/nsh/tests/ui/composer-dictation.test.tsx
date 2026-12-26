import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { composerDictationStates } from "../../src/ui/composer-dictation.states";
import reactDark from "../../units/composer-dictation/react.dark.layout.json";
import reactLight from "../../units/composer-dictation/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...composerDictationStates];
const MAIN = "composer-dictation-trigger";
const OTHER = "composer-dictation-rtl";
const overlays = (params: Record<string, string> = {}) => openUnit("composer-dictation", {}, { overlay: "1", ...params });
const toggle = (id: string) => `id:${id}-toggle`;

describe("ComposerDictation", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("composer-dictation", { colorScheme: scheme });
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === `${id}-start`);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}-start`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}-start`)?.height, fill: app.viewStyle(`id:${id}-start`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("composer-dictation");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("the mic is a button named Start dictation, disabled when the composer is, absent without a trigger", async () => {
    const app = await openUnit("composer-dictation");
    const start = app.accessibility(`id:${MAIN}-start`);
    expect({ role: start?.role, label: start?.label, disabled: start?.disabled }).toEqual({ role: "button", label: t("chat.dictation.start"), disabled: false });
    expect(app.accessibility("id:composer-dictation-disabled-start")?.disabled).toBe(true);
    expect(app.count("id:composer-dictation-no-trigger-start")).toBe(0);
  });

  test("a press on the mic starts once and opens the recording overlay; a disabled mic does nothing", async () => {
    const app = await openUnit("composer-dictation");
    await app.press(`id:${MAIN}-start`);
    expect(probeCount(app, `${MAIN}:start`)).toBe(1);
    expect(probeCount(app, `${MAIN}:onStart`)).toBe(1);
    expect(app.accessibility(`id:${MAIN}-overlay`)?.label).toBe(t("chat.dictation.overlayAria"));
    expect(app.accessibility(`id:${MAIN}-start`)?.disabled).toBe(true);
    await app.press("id:composer-dictation-disabled-start").catch(() => undefined);
    expect(probeCount(app, "composer-dictation-disabled:start")).toBe(0);
  });

  test("the shortcut starts, then sends exactly once with auto-send on", async () => {
    const app = await openUnit("composer-dictation");
    await app.press(toggle(MAIN));
    expect(probeCount(app, `${MAIN}:start`)).toBe(1);
    await app.press(toggle(MAIN));
    expect(probeCount(app, `${MAIN}:onSendStart`)).toBe(1);
    expect(probeCount(app, `${MAIN}:send:transcript`)).toBe(1);
    expect(probeCount(app, `${MAIN}:insert:transcript`)).toBe(0);
  });

  test("with auto-send off the shortcut inserts", async () => {
    const app = await openUnit("composer-dictation", {}, { autoSend: "0" });
    await app.press(toggle(MAIN));
    await app.press(toggle(MAIN));
    expect(probeCount(app, `${MAIN}:insert:transcript`)).toBe(1);
    expect(probeCount(app, `${MAIN}:send:transcript`)).toBe(0);
  });

  test("Enter confirms only the recording owner, Escape cancels it and frees the next composer", async () => {
    const app = await openUnit("composer-dictation");
    await app.press(toggle(OTHER));
    await app.keyboard.press("enter");
    expect(probeCount(app, `${OTHER}:send:transcript`)).toBe(1);
    expect(probeCount(app, `${MAIN}:send:transcript`)).toBe(0);
    await app.press(toggle(OTHER));
    await app.keyboard.press("escape");
    expect(probeCount(app, `${OTHER}:cancel`)).toBe(1);
    await app.press(toggle(MAIN));
    expect(probeCount(app, `${MAIN}:start`)).toBe(1);
  });

  test("a mic in another composer cannot start or confirm the owned recording", async () => {
    const app = await openUnit("composer-dictation");
    await app.press(toggle(OTHER));
    await app.press(toggle(MAIN));
    await app.press(`id:${MAIN}-start`);
    expect(probeCount(app, `${MAIN}:start`)).toBe(0);
    expect(probeCount(app, `${OTHER}:confirm`)).toBe(0);
    await app.press(toggle(OTHER));
    expect(probeCount(app, `${OTHER}:send:transcript`)).toBe(1);
  });

  test("a start-only request starts an idle composer but never confirms its recording", async () => {
    const app = await openUnit("composer-dictation");
    await app.press(`id:${MAIN}-start-only`);
    await app.press(`id:${MAIN}-start-only`);
    expect(probeCount(app, `${MAIN}:start`)).toBe(1);
    expect(probeCount(app, `${MAIN}:confirm`)).toBe(0);
  });

  test("behind a read-only row Enter inserts and never sends, even with auto-send on", async () => {
    const app = await openUnit("composer-dictation", {}, { readOnly: "1" });
    await app.press(toggle(MAIN));
    await app.keyboard.press("enter");
    expect(probeCount(app, `${MAIN}:insert:transcript`)).toBe(1);
    expect(probeCount(app, `${MAIN}:send:transcript`)).toBe(0);
  });

  test("Enter keeps the recording on the Tab stop where Space cancels it", async () => {
    const recordingAfter = async (tabs: number, key: string) => {
      const app = await openUnit("composer-dictation");
      await app.press(toggle(MAIN));
      for (let step = 0; step < tabs; step++) await app.keyboard.press("tab");
      await app.keyboard.press(key);
      return { cancelled: probeCount(app, `${MAIN}:cancel`), sent: probeCount(app, `${MAIN}:send:transcript`) };
    };
    let stop = 0;
    for (let tabs = 1; tabs <= 30 && stop === 0; tabs++) {
      if ((await recordingAfter(tabs, "space")).cancelled === 1) stop = tabs;
    }
    expect(stop).toBeGreaterThan(0);
    expect(await recordingAfter(stop, "enter")).toEqual({ cancelled: 0, sent: 1 });
  });

  test("behind the message selection bar Escape and Enter pass through and the shortcut inserts", async () => {
    const app = await openUnit("composer-dictation", {}, { selecting: "1" });
    await app.press(toggle(MAIN));
    await app.keyboard.press("escape");
    await app.keyboard.press("enter");
    expect(probeCount(app, `${MAIN}:cancel`)).toBe(0);
    expect(probeCount(app, `${MAIN}:confirm`)).toBe(0);
    await app.press(toggle(MAIN));
    expect(probeCount(app, `${MAIN}:insert:transcript`)).toBe(1);
    expect(probeCount(app, `${MAIN}:send:transcript`)).toBe(0);
  });

  test("the recording is published while it runs and cleared when it ends", async () => {
    const app = await openUnit("composer-dictation");
    await app.press(toggle(MAIN));
    expect(probeCount(app, `${MAIN}:recording:recording`)).toBeGreaterThan(0);
    const cleared = probeCount(app, `${MAIN}:recording:none`);
    await app.press(toggle(MAIN));
    expect(probeCount(app, `${MAIN}:recording:none`)).toBe(cleared + 1);
  });

  test("recording shows Listening, the duration and cancel, insert and send buttons, each pressed once", async () => {
    const app = await overlays();
    const id = "composer-dictation-recording";
    expect(app.texts()).toContain(t("chat.dictation.listening"));
    expect(app.texts()).toContain("1:15");
    for (const [part, key] of [["cancel", "chat.dictation.cancel"], ["insert", "chat.dictation.insert"], ["send", "chat.dictation.insertAndSend"]] as const) {
      expect(app.accessibility(`id:${id}-${part}`)?.label).toBe(t(key));
    }
    await app.press(`id:${id}-insert`);
    expect(probeCount(app, `${id}:insert:transcript`)).toBe(1);
    const send = "composer-dictation-rtl-recording";
    await app.press(`id:${send}-send`);
    expect(probeCount(app, `${send}:onSendStart`)).toBe(1);
    expect(probeCount(app, `${send}:send:transcript`)).toBe(1);
    await app.press("id:composer-dictation-mobile-recording-cancel");
    expect(probeCount(app, "composer-dictation-mobile-recording:cancel")).toBe(1);
  });

  test("a recording warning shows below the placeholder, a model download shows its progress instead", async () => {
    const app = await overlays();
    expect(app.shows("id:composer-dictation-recording-warning-warning")).toBe(true);
    expect(app.texts()).toContain(t("chat.dictation.downloadingModelProgress", { percent: "42" }));
    expect(app.texts()).toContain(t("chat.dictation.downloadingModel"));
    expect(app.count("id:composer-dictation-downloading-warning")).toBe(0);
  });

  test("uploading shows Processing and a cancel button", async () => {
    const app = await overlays();
    const id = "composer-dictation-uploading";
    expect(app.texts()).toContain(t("chat.dictation.processing"));
    expect(app.shows(`id:${id}-spinner`)).toBe(true);
    await app.press(`id:${id}-cancel`);
    expect(probeCount(app, `${id}:cancel`)).toBe(1);
  });

  test("a failure offers discard and retry, and insert only when a transcript was salvaged", async () => {
    const app = await overlays();
    expect(app.texts()).toContain(t("chat.dictation.failed"));
    expect(app.count("id:composer-dictation-failed-accept")).toBe(0);
    await app.press("id:composer-dictation-failed-retry");
    expect(probeCount(app, "composer-dictation-failed:insert:transcript")).toBe(1);
    const salvage = "composer-dictation-failed-salvage";
    expect(app.texts()).toContain("The connection to the transcription server was lost");
    await app.press(`id:${salvage}-accept`);
    expect(probeCount(app, `${salvage}:acceptPartial`)).toBe(1);
    expect(app.count(`id:${salvage}-overlay`)).toBe(0);
  });

  test("discarding a failure closes the overlay without inserting", async () => {
    const app = await overlays();
    const id = "composer-dictation-failed-salvage";
    await app.press(`id:${id}-discard`);
    expect(probeCount(app, `${id}:discard`)).toBe(1);
    expect(app.count(`id:${id}-overlay`)).toBe(0);
    expect(probeCount(app, `${id}:insert:transcript`)).toBe(0);
  });

  test("turning dictation off hides the mic but keeps a running recording's controls until it ends", async () => {
    const app = await overlays();
    expect(app.count("id:composer-dictation-off-start")).toBe(0);
    const id = "composer-dictation-off-recording";
    expect(app.shows(`id:${id}-overlay`)).toBe(true);
    await app.press(`id:${id}-insert`);
    expect(probeCount(app, `${id}:insert:transcript`)).toBe(1);
    expect(app.count(`id:${id}-overlay`)).toBe(0);
    expect(app.count(`id:${id}-start`)).toBe(0);
  });

  test("hovering the mic shows its label with the shortcut", async () => {
    const app = await openUnit("composer-dictation");
    await app.hover(`id:${MAIN}-start`);
    await app.waitUntil(() => app.shows(`id:${MAIN}-tooltip`));
    expect(app.texts()).toContain("⌘⇧D");
  });
});
