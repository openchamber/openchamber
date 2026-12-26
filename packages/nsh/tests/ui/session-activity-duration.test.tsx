import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { sessionActivityDurationStates } from "../../src/ui/session-activity-duration.states";
import interactions from "../../units/session-activity-duration/interactions.json";
import reactDark from "../../units/session-activity-duration/react.dark.layout.json";
import reactLight from "../../units/session-activity-duration/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const unit = "session-activity-duration";
const states = sessionActivityDurationStates;
const running = `${unit}-running`;
const live = `${unit}-live`;

describe("SessionActivityDuration", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      await app.waitFor(`id:${running}`);
      for (const { id, english } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        const selector = `id:${id}`;
        const frame = `id:${id}-frame`;
        expect(react.nodes.some((node: { testID: string | null }) => node.testID === `${id}-frame`)).toBe(true);
        expect(app.count(frame)).toBe(1);
        if (english === null) {
          expect(expected).toBeUndefined();
          expect(app.count(selector)).toBe(0);
          continue;
        }
        expect(expected).toBeDefined();
        if (!expected) continue;
        expect(app.count(selector)).toBe(1);
        expectReactBox({ id, height: app.layout(selector)?.height, fill: app.viewStyle(selector)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
        expect(expected.text).toBeTruthy();
        expect(app.shows(`${frame} >> text:${expected.text}`)).toBe(true);
        expect(app.spanStyle(`${selector} >> text:${expected.text}`).color).toBe(expected.color);
      }
    });
  }

  test("formats each duration, including thresholds and zeros, or leaves the readout absent", async () => {
    const app = await openUnit(unit, {}, { english: "true" });
    for (const { id, english, props } of states) {
      const selector = `id:${id}`;
      if (english === null) {
        expect(app.count(selector)).toBe(0);
        continue;
      }
      expect(app.shows(`id:${id}-frame >> text:${english}`)).toBe(true);
      expect(app.accessibility(selector)).toMatchObject({
        role: "text",
        name: props.running ? `Active for ${english}` : `Last turn took ${english}`,
      });
    }
  });

  test("translates the readout and leaves it at the RTL frame's start", async () => {
    const app = await openUnit(unit);
    await app.waitFor(`id:${running}`);
    const id = `${unit}-rtl`;
    expect(app.shows(`id:${id}-frame >> text:1год 2хв`)).toBe(true);
    expect(app.accessibility(`id:${id}`)?.name).toBe("Останній хід тривав 1год 2хв");
    const text = app.layout(`id:${id}`);
    const frame = app.layout(`id:${id}-frame`);
    expect(text && frame ? text.x + text.width : null).toBe(frame ? frame.x + frame.width : undefined);
  });

  test("updates each second while running and freezes at the finished duration", async () => {
    const app = await openUnit(unit, { clock: { time: 100_000 } }, { live: "true" });
    const name = () => app.accessibility(`id:${live}`)?.name;
    expect(name()).toBe("Active for 7s");
    await app.clock?.runFor(1_000);
    expect(name()).toBe("Active for 8s");
    await app.clock?.runFor(1_000);
    expect(name()).toBe("Active for 9s");
    await app.clock?.runFor(500);
    expect(name()).toBe("Last turn took 12s");
    await app.clock?.runFor(2_000);
    expect(name()).toBe("Last turn took 12s");
  });

  test("a row that names only its session shows the start the app keeps for it", async () => {
    const app = await openUnit(unit, { clock: { time: 100_000 } }, { stored: "true" });
    expect(app.accessibility(`id:${unit}-stored`)?.name).toBe("Active for 7s");
  });

  for (const interaction of interactions) {
    test(`${interaction.id} shows the accessible description on hover`, async () => {
      const app = await openUnit(unit);
      const trigger = `id:${interaction.from}`;
      await app.waitFor(trigger);
      const description = app.accessibility(trigger)?.name;
      expect(description).toBeTruthy();
      expect(app.texts()).not.toContain(description);
      for (const step of interaction.steps) await app.hover(`id:${step.hover}`);
      await app.waitUntil(() => app.texts().some((text) => text === description));
    });
  }

  test("paused running readouts stand still", async () => {
    const app = await openUnit(unit, { clock: { time: 100_000 } }, { english: "true" });
    const name = () => app.accessibility(`id:${running}`)?.name;
    expect(name()).toBe("Active for 7s");
    await app.clock?.runFor(3_000);
    expect(name()).toBe("Active for 7s");
  });
});
