import { describe, expect, test } from "nsh/test";

import { browserAddressSuggestionsStates } from "../../src/ui/browser-address-suggestions.states";
import interactions from "../../units/browser-address-suggestions/interactions.json";
import reactDark from "../../units/browser-address-suggestions/react.dark.layout.json";
import reactLight from "../../units/browser-address-suggestions/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHeightsAndFills } from "../helpers/reference-a";

const unit = "browser-address-suggestions";
const base = `${unit}-base`;
const firstRow = `${base}-row-0`;
const secondRow = `${base}-row-1`;
const forget = `${firstRow}-forget`;
const tooltip = `${forget}-tooltip`;
const docsUrl = "https://docs.example.com/";
const previewUrl = "https://preview.example.com:8443/start";

describe("BrowserAddressSuggestions", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const { id, props } of browserAddressSuggestionsStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (props.entries.length === 0) {
          expect(expected).toBeUndefined();
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
        } else {
          if (!expected) throw new Error(`Missing React address suggestions fixture ${id}`);
          expect(app.shows(`id:${id}`)).toBe(true);
          for (const [index] of props.entries.entries()) {
            expect(react.nodes.some((node: { testID: string | null }) => node.testID === `${id}-row-${index}`)).toBe(true);
          }
        }
      }
      expectHeightsAndFills(app, react);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(unit);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("empty history leaves no option or remove button to press", async () => {
    const app = await openUnit(unit);
    const empty = `${unit}-empty`;
    await expect(app.press(`id:${empty}-row-0`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_NOT_FOUND" });
    await expect(app.press(`id:${empty}-row-0-forget`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_NOT_FOUND" });
  });

  test("names the list, each option and every remove button for assistive technology", async () => {
    const app = await openUnit(unit);
    for (const { id, props } of browserAddressSuggestionsStates) {
      if (props.entries.length === 0) {
        expect(app.accessibility(`id:${id}`)).toBeNull();
        continue;
      }
      expect(app.accessibility(`id:${id}`)).toMatchObject({ role: "listbox", name: "Recent addresses" });
      for (const [index, entry] of props.entries.entries()) {
        const row = `${id}-row-${index}`;
        const title = entry.title || (entry.url === "about:blank" ? "" : new URL(entry.url).host || entry.url);
        expect(app.accessibility(`id:${row}`)).toMatchObject({
          role: "option",
          name: [title, entry.url].filter(Boolean).join(" "),
          selected: index === props.activeIndex,
        });
        expect(app.accessibility(`id:${row}-forget`)).toMatchObject({
          role: "button",
          name: "Remove from history",
          disabled: false,
        });
      }
    }
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openUnit(unit, { clock: {} });
      for (const step of interaction.steps) {
        if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
        if ("press" in step && step.press) await app.drag(`id:${step.press}`, {}, { hold: 0 });
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
        if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
      }

      switch (interaction.id) {
        case `${unit}-highlighted-by-pointer`:
          expect(probeCount(app, `${base}:onHighlight:1`)).toBe(1);
          expect(app.accessibility(`id:${secondRow}`)?.selected).toBe(true);
          expect(app.viewStyle(`id:${secondRow}`)?.backgroundColor).toBeTruthy();
          expect(app.viewStyle(`id:${secondRow}-forget`)?.effectiveOpacity).toBe(1);
          break;
        case `${unit}-selected-by-pointer`:
          expect(probeCount(app, `${base}:onSelect:${docsUrl}`)).toBe(1);
          expect(probeCount(app, `${base}:onForget:${docsUrl}`)).toBe(0);
          expect(app.count(`id:${base}`)).toBe(0);
          break;
        case `${unit}-forgotten-by-pointer`:
          expect(probeCount(app, `${base}:onForget:${docsUrl}`)).toBe(1);
          expect(probeCount(app, `${base}:onSelect:${docsUrl}`)).toBe(0);
          expect(app.count(`id:${secondRow}`)).toBe(0);
          expect(app.accessibility(`id:${firstRow}`)?.name).toBe(`preview.example.com:8443 ${previewUrl}`);
          break;
        case `${unit}-tooltip-dismissed-by-keyboard`:
          await app.waitFor(`id:${tooltip}`, { state: "gone" });
          expect(app.viewStyle(`id:${forget}`)?.effectiveOpacity).toBe(1);
          break;
        case `${unit}-keyboard-does-not-remove`:
          expect(probeCount(app, `${base}:onForget:${docsUrl}`)).toBe(0);
          expect(probeCount(app, `${base}:onSelect:${docsUrl}`)).toBe(0);
          expect(app.count(`id:${secondRow}`)).toBe(1);
          break;
        default:
          expect(app.viewStyle(`id:${forget}`)?.effectiveOpacity).toBe(1);
          expect(app.texts()).toContain("Remove from history");
      }
    });
  }

});
