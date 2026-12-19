import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { MOBILE_PILL_PARAMS, mobilePillComposerStates } from "../../src/ui/mobile-pill-composer.states";
import reactDark from "../../units/mobile-pill-composer/react.dark.layout.json";
import reactLight from "../../units/mobile-pill-composer/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...mobilePillComposerStates];
const UNIT = "mobile-pill-composer";

describe("MobilePillComposer", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(UNIT);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("the inline action sends content while the session is idle, once", async () => {
    const app = await openUnit(UNIT);
    const send = app.accessibility("id:mobile-pill-composer-draft-send");
    expect(send?.role).toBe("button");
    expect(send?.label).toBe("Send message");
    expect(app.count("id:mobile-pill-composer-draft-send-icon-arrow-up")).toBe(1);
    await app.press("id:mobile-pill-composer-draft-send");
    expect(probeCount(app, "mobile-pill-composer-draft:primary")).toBe(1);
  });

  test("a draft typed during a run queues, with a bare Stop before it and the mic first", async () => {
    const app = await openUnit(UNIT);
    expect(app.accessibility("id:mobile-pill-composer-running-draft-send")?.label).toBe("Queue message");
    expect(app.count("id:mobile-pill-composer-running-draft-send-icon-time")).toBe(1);
    expect(app.count("id:mobile-pill-composer-running-draft-stop-disc")).toBe(0);
    const mic = app.layout("id:mobile-pill-composer-running-draft-dictation")?.x ?? 0;
    const stop = app.layout("id:mobile-pill-composer-running-draft-stop")?.x ?? 0;
    const queue = app.layout("id:mobile-pill-composer-running-draft-send")?.x ?? 0;
    expect(mic).toBeLessThan(stop);
    expect(stop).toBeLessThan(queue);
    await app.press("id:mobile-pill-composer-running-draft-stop");
    expect(probeCount(app, "mobile-pill-composer-running-draft:abort")).toBe(1);
  });

  test("the same disc sends when follow-ups steer", async () => {
    const app = await openUnit(UNIT, {}, { [MOBILE_PILL_PARAMS.followUp]: "steer" });
    expect(app.accessibility("id:mobile-pill-composer-running-draft-send")?.label).toBe("Send message");
    expect(app.accessibility("id:mobile-pill-composer-running-draft-stop")?.label).toBe("Stop generating");
    expect(app.count("id:mobile-pill-composer-running-draft-send-icon-arrow-up")).toBe(1);
  });

  test("a running composer that cannot queue keeps the send arrow", async () => {
    const app = await openUnit(UNIT);
    expect(app.count("id:mobile-pill-composer-running-no-queue-send-icon-arrow-up")).toBe(1);
  });

  test("a run with an empty input shows Stop in the disc", async () => {
    const app = await openUnit(UNIT);
    expect(app.count("id:mobile-pill-composer-running-empty-stop-disc")).toBe(1);
    expect(app.count("id:mobile-pill-composer-running-empty-send")).toBe(0);
  });

  test("a new-session draft sends inline; no session shows no send", async () => {
    const app = await openUnit(UNIT);
    expect(app.accessibility("id:mobile-pill-composer-new-session-send")?.label).toBe("Send message");
    expect(app.count("id:mobile-pill-composer-no-session-send")).toBe(0);
  });

  test("a confirmed outage does not advertise queueing and disables send and stop", async () => {
    const app = await openUnit(UNIT, {}, { [MOBILE_PILL_PARAMS.offline]: "true" });
    expect(app.accessibility("id:mobile-pill-composer-running-draft-send")?.label).toBe("Reconnect to send");
    expect(app.count("id:mobile-pill-composer-running-draft-send-icon-arrow-up")).toBe(1);
    expect(app.enabled("id:mobile-pill-composer-running-draft-send")).toBe(false);
    expect(app.enabled("id:mobile-pill-composer-running-draft-stop")).toBe(false);
    expect(app.texts()).toContain("Draft message");
  });

  test("a press on the prompt expands the composer", async () => {
    const app = await openUnit(UNIT);
    await app.press("id:mobile-pill-composer-empty-prompt");
    expect(probeCount(app, "mobile-pill-composer-empty:expand")).toBe(1);
  });
});
