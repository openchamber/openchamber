import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { dictationStatusControlsStates } from "../../src/ui/dictation-status-controls.states";
import reactDark from "../../units/dictation-status-controls/react.dark.layout.json";
import reactLight from "../../units/dictation-status-controls/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...dictationStatusControlsStates];
const id = (state: string) => `dictation-status-controls-${state}`;

describe("DictationStatusControls", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("dictation-status-controls", { colorScheme: scheme });
      for (const { id: stateID } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === stateID);
        if (!expected) {
          expect({ id: stateID, shown: app.count(`id:${stateID}`) }).toEqual({ id: stateID, shown: 0 });
          continue;
        }
        expectReactBox({ id: stateID, height: app.layout(`id:${stateID}`)?.height, fill: app.viewStyle(`id:${stateID}`)?.backgroundColor ?? null }, {
          id: stateID, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("dictation-status-controls");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("idle draws no controls", async () => {
    const app = await openUnit("dictation-status-controls");
    expect(app.count(`id:${id("idle")}-status`)).toBe(0);
  });

  test("uploading says it is transcribing, with no buttons", async () => {
    const app = await openUnit("dictation-status-controls");
    expect(app.texts()).toContain("Transcribing...");
    expect(app.count(`id:${id("uploading")}-cancel`)).toBe(0);
  });

  test("recording shows the duration as minutes and seconds, named as listening", async () => {
    const app = await openUnit("dictation-status-controls");
    expect(app.accessibility(`id:${id("recording")}-duration`)?.name).toBe("1:15");
    expect(app.accessibility(`id:${id("recording-bare")}-duration`)?.name).toBe("60:01");
    expect(app.accessibility(`id:${id("recording")}-status`)?.label).toBe("Listening...");
    expect(app.texts()).toContain("Downloading speech model...");
  });

  test("recording's buttons cancel and insert once each", async () => {
    const app = await openUnit("dictation-status-controls");
    const cancel = app.accessibility(`id:${id("recording")}-cancel`);
    expect({ role: cancel?.role, name: cancel?.name }).toEqual({ role: "button", name: "Discard dictation" });
    expect(app.accessibility(`id:${id("recording")}-insert`)?.name).toBe("Insert transcript");
    await app.press(`id:${id("recording")}-cancel`);
    await app.press(`id:${id("recording")}-insert`);
    expect(probeCount(app, `cancel:${id("recording")}`)).toBe(1);
    expect(probeCount(app, `finish:${id("recording")}`)).toBe(1);
  });

  test("Tab reaches cancel first, then insert, and Space presses the focused one", async () => {
    const app = await openUnit("dictation-status-controls");
    await app.keyboard.press("tab");
    await app.keyboard.press("space");
    expect(probeCount(app, `cancel:${id("recording")}`)).toBe(1);
    expect(probeCount(app, `finish:${id("recording")}`)).toBe(0);
    await app.keyboard.press("tab");
    await app.keyboard.press("space");
    expect(probeCount(app, `finish:${id("recording")}`)).toBe(1);
    expect(probeCount(app, `cancel:${id("recording")}`)).toBe(1);
  });

  test("the downloading recording names the download instead of a waveform, still with its duration", async () => {
    const app = await openUnit("dictation-status-controls");
    expect(app.accessibility(`id:${id("downloading")}-duration`)?.name).toBe("0:04");
    expect(app.accessibility(`id:${id("rtl")}-duration`)?.name).toBe("0:09");
    expect(app.accessibility(`id:${id("downloading")}-status`)?.label).toBe("Listening...");
  });

  test("every failure button is a button named after its action", async () => {
    const app = await openUnit("dictation-status-controls");
    for (const [key, name] of [["discard", "Discard recording"], ["retry", "Retry transcription"], ["accept", "Insert transcript"]] as const) {
      const node = app.accessibility(`id:${id("failed-partial")}-${key}`);
      expect({ key, role: node?.role, name: node?.name }).toEqual({ key, role: "button", name });
    }
    expect(app.count(`id:${id("narrow")}-accept`)).toBe(1);
  });

  test("a recording without actions presses do nothing", async () => {
    const app = await openUnit("dictation-status-controls");
    await app.press(`id:${id("recording-bare")}-cancel`);
    expect(probeCount(app, `cancel:${id("recording-bare")}`)).toBe(0);
  });

  test("a failure offers discard and retry, and insert only with a partial transcript", async () => {
    const app = await openUnit("dictation-status-controls");
    expect(app.texts()).toContain("Transcription failed");
    expect(app.count(`id:${id("failed")}-accept`)).toBe(0);
    expect(app.accessibility(`id:${id("failed-partial")}-accept`)?.name).toBe("Insert transcript");
    await app.press(`id:${id("failed")}-discard`);
    await app.press(`id:${id("failed")}-retry`);
    await app.press(`id:${id("failed-partial")}-accept`);
    expect(probeCount(app, `discard:${id("failed")}`)).toBe(1);
    expect(probeCount(app, `retry:${id("failed")}`)).toBe(1);
    expect(probeCount(app, `acceptPartial:${id("failed-partial")}`)).toBe(1);
  });
});
