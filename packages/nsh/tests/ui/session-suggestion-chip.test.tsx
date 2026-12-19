import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { sessionSuggestionChipStates } from "../../src/ui/session-suggestion-chip.states";
import interactions from "../../units/session-suggestion-chip/interactions.json";
import reactDark from "../../units/session-suggestion-chip/react.dark.layout.json";
import reactLight from "../../units/session-suggestion-chip/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "session-suggestion-chip";
const base = `${unit}-base`;
const narrow = `${unit}-narrow`;
const apply = `${base}-apply`;
const dismiss = `${base}-dismiss`;
const applyTooltip = `${apply}-tooltip`;
const dismissTooltip = `${dismiss}-tooltip`;

const suggestion = (id: string) => sessionSuggestionChipStates.find((state) => state.id === id)?.suggestion;
const applied = (app: App, id: string) => probeCount(app, `${id}:apply:${suggestion(id)}`);
const dismissed = (app: App, id: string) => probeCount(app, `${id}:dismiss`);

async function play(app: App, name: string) {
  const interaction = interactions.find(({ id }) => id === `${unit}-${name}`);
  if (!interaction) throw new Error(`Unknown interaction: ${name}`);
  for (const step of interaction.steps) {
    if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
    else if ("press" in step) await app.press(`id:${step.press}`);
    else if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
    else if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
  }
}

describe("SessionSuggestionChip", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const { id } of sessionSuggestionChipStates) {
        for (const testID of [id, `${id}-frame`, `${id}-apply`, `${id}-dismiss`]) {
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === testID);
          if (!expected) {
            expect({ testID, shown: app.count(`id:${testID}`) }).toEqual({ testID, shown: 0 });
            continue;
          }
          expectReactBox({
            testID,
            height: app.layout(`id:${testID}`)?.height,
            fill: app.viewStyle(`id:${testID}`)?.backgroundColor ?? null,
          }, { testID, height: expected.bounds.height, fill: expected.background });
        }
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(unit);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("names both buttons and leaves hidden or missing suggestions out of the focus order", async () => {
    const app = await openUnit(unit);
    for (const { id, hidden, suggestion } of sessionSuggestionChipStates) {
      if (hidden || !suggestion) {
        expect(app.count(`id:${id}-apply`)).toBe(0);
        expect(app.count(`id:${id}-dismiss`)).toBe(0);
      } else {
        expect(app.accessibility(`id:${id}-apply`)).toMatchObject({ role: "button", name: "Use suggested message" });
        expect(app.accessibility(`id:${id}-dismiss`)).toMatchObject({ role: "button", name: "Dismiss suggestion" });
      }
    }
  });

  for (const [interaction, tooltip, text] of [
    ["apply-hover", applyTooltip, suggestion(base)],
    ["dismiss-hover", dismissTooltip, "Dismiss suggestion"],
    ["apply-focused", applyTooltip, suggestion(base)],
  ] as const) {
    test(`shows the hint for ${interaction} without activating either action`, async () => {
      const app = await openUnit(unit);
      await play(app, interaction);
      expect(app.shows(`id:${tooltip}`)).toBe(true);
      expect(app.texts()).toContain(text);
      if (interaction === "apply-focused") {
        expect(app.viewStyle(`id:${apply}`)?.backgroundColor).toBeTruthy();
      }
      expect(applied(app, base)).toBe(0);
      expect(dismissed(app, base)).toBe(0);
    });
  }

  for (const interaction of ["tooltip-escaped", "hover-tooltip-escaped"]) {
    test(`Escape closes the hint without applying or dismissing the suggestion (${interaction})`, async () => {
      const app = await openUnit(unit);
      await play(app, interaction);
      await app.waitUntil(() => !app.shows(`id:${applyTooltip}`));
      expect(app.shows(`id:${base}`)).toBe(true);
      expect(applied(app, base)).toBe(0);
      expect(dismissed(app, base)).toBe(0);
    });
  }

  for (const [interaction, id] of [["applied", narrow], ["keyboard-applied", base]] as const) {
    test(`${interaction} passes the entire suggestion once`, async () => {
      const app = await openUnit(unit);
      await play(app, interaction);
      await app.waitUntil(() => applied(app, id) === 1);
      expect(app.count(`id:${id}`)).toBe(0);
      expect(dismissed(app, id)).toBe(0);
    });
  }

  for (const interaction of ["dismissed", "keyboard-dismissed"]) {
    test(`${interaction} clears the suggestion once`, async () => {
      const app = await openUnit(unit);
      await play(app, interaction);
      await app.waitUntil(() => app.count(`id:${base}`) === 0);
      expect(dismissed(app, base)).toBe(1);
      expect(applied(app, base)).toBe(0);
    });
  }

  test("ignores another dismiss while the write is pending, then allows a retry after failure", async () => {
    const app = await openUnit(unit, { clock: {} });
    const id = `${unit}-retry`;
    const control = `id:${id}-dismiss`;
    await app.press(control);
    await app.press(control);
    expect(dismissed(app, id)).toBe(1);
    expect(app.shows(`id:${id}`)).toBe(true);
    await app.clock?.runFor(1000);
    expect(app.shows(`id:${id}`)).toBe(true);
    await app.press(control);
    expect(dismissed(app, id)).toBe(2);
    expect(app.count(`id:${id}`)).toBe(0);
  });

  test("a touch long press shows the hint without applying the suggestion and then closes it", async () => {
    const app = await openUnit(unit, { platform: "ios", clock: {} });
    await app.longPress(`id:${apply}`);
    expect(app.shows(`id:${applyTooltip}`)).toBe(true);
    expect(applied(app, base)).toBe(0);
    await app.clock?.runFor(1800);
    expect(app.shows(`id:${applyTooltip}`)).toBe(false);
    await app.press(`id:${apply}`);
    expect(applied(app, base)).toBe(1);
  });
});
