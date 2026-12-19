import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { BAR_PITCH, BAR_WIDTH, barCapacity, barHeight } from "../../src/ui/dictation-waveform";
import { dictationWaveformStates } from "../../src/ui/dictation-waveform.states";
import reactDark from "../../units/dictation-waveform/react.dark.layout.json";
import reactLight from "../../units/dictation-waveform/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...dictationWaveformStates];

describe("DictationWaveform", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's size, ${scheme}`, async () => {
      const app = await openUnit("dictation-waveform", { colorScheme: scheme });
      let compared = 0;
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) continue;
        compared += 1;
        const box = app.layout(`id:${id}`);
        expectReactBox({ id, width: box?.width, height: box?.height }, { id, width: expected.bounds.width, height: expected.bounds.height });
      }
      expect(compared).toBe(states.length);
    });
  }

  test("a bar grows from a 2-point dot at silence to the full height at level 1, on React's curve", () => {
    expect(barHeight(0, 16)).toBe(BAR_WIDTH);
    expect(barHeight(1, 16)).toBe(16);
    expect(Math.abs(barHeight(0.5, 16) - (2 + 14 * Math.pow(0.5, 0.65))) < 1e-9).toBe(true);
    expect(barHeight(1, 1)).toBe(BAR_WIDTH);
  });

  test("the canvas holds one bar per 5 points, at least one", () => {
    expect(BAR_PITCH).toBe(5);
    expect(barCapacity(240)).toBe(48);
    expect(barCapacity(3)).toBe(1);
  });

  test("each waveform subscribes to its level source once and is hidden from assistive technologies", async () => {
    const app = await openUnit("dictation-waveform");
    for (const { id } of states) {
      expect({ id, subscribed: probeCount(app, `subscribe:${id}`) }).toEqual({ id, subscribed: 1 });
      expect(app.accessibility(`id:${id}`)).toBe(null);
    }
  });

  test("stopping unsubscribes and a restart subscribes again", async () => {
    const app = await openUnit("dictation-waveform");
    await app.press("id:dictation-waveform-toggle");
    expect(app.count("id:dictation-waveform-restart")).toBe(0);
    expect(probeCount(app, "unsubscribe:dictation-waveform-restart")).toBe(1);
    await app.press("id:dictation-waveform-toggle");
    await app.waitFor("id:dictation-waveform-restart");
    expect(probeCount(app, "subscribe:dictation-waveform-restart")).toBe(2);
  });
});
