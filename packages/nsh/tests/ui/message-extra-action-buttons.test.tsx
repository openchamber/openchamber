import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { messageExtraActionButtonsStates } from "../../src/ui/message-extra-action-buttons.states";
import interactions from "../../units/message-extra-action-buttons/interactions.json";
import reactDark from "../../units/message-extra-action-buttons/react.dark.layout.json";
import reactLight from "../../units/message-extra-action-buttons/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";
import type { ReferenceDump } from "../helpers/react-reference";

const unit = "message-extra-action-buttons";
const base = `${unit}-base`;
const hint = `${base}-tooltip`;
const review = `${base}-action-review`;
const open = `${base}-action-open`;
const select = (id: string) => `id:${id}`;
const keys = new Map([
  ["ArrowDown", "down"], ["ArrowUp", "up"], ["Control+n", "ctrl+n"], ["Control+p", "ctrl+p"], [" ", "space"],
]);
type ActionReference = { nodes: (ReferenceDump["nodes"][number] & { text?: string | null })[] };
const references = { light: reactLight, dark: reactDark } satisfies Record<string, ActionReference>;

async function play(app: App, interaction: (typeof interactions)[number]) {
  for (const step of interaction.steps) {
    if (step.key) await app.keyboard.press(keys.get(step.key) ?? step.key.toLowerCase());
    if ("press" in step && step.press) await app.press(select(step.press));
    if ("hover" in step && step.hover) await app.hover(select(step.hover));
    if ("focus" in step && step.focus) {
      const target = select(`${step.focus}-tooltip`);
      for (let tab = 0; tab <= messageExtraActionButtonsStates.length && app.count(target) === 0; tab++) {
        await app.keyboard.press("tab");
      }
      await app.waitFor(target);
    }
    if (step.waitFor) await app.waitFor(select(step.waitFor));
  }
}

describe("MessageExtraActionButtons", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`matches React's visible states, height, fill and text in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      const reference: ActionReference = references[scheme];
      for (const { id, actions, open: startsOpen } of messageExtraActionButtonsStates) {
        expect(reference.nodes.some((node) => node.testID === id)).toBe(Boolean(actions?.length));
        expect(app.count(select(id))).toBe(actions?.length ? 1 : 0);
        if (actions?.length) {
          expect(app.accessibility(select(id))).toMatchObject({
            role: "button", name: "More actions", disabled: false, expanded: Boolean(startsOpen),
          });
        }
        for (const action of actions ?? []) {
          const item = `${id}-action-${action.id}`;
          expect(reference.nodes.some((node) => node.testID === item)).toBe(Boolean(startsOpen));
          expect(app.count(select(item))).toBe(startsOpen ? 1 : 0);
          if (startsOpen) {
            expect(app.accessibility(select(item))).toMatchObject({ role: "menuitem", name: action.label, disabled: false });
          }
        }
      }
      expectReferenceBoxes(app, reference);
      const texts = app.texts();
      for (const node of reference.nodes) if (node.text) expect(texts).toContain(node.text);
    });
  }

  test("an absent or empty action list leaves no control to press", async () => {
    const app = await openUnit(unit, {}, { initialClosed: "true" });
    for (const state of ["absent", "empty"]) {
      const id = `${unit}-${state}`;
      await expect(app.press(select(id))).rejects.toMatchObject({ code: "ERR_NSH_TEST_NOT_FOUND" });
      expect(probeCount(app, `${id}-frame`)).toBe(0);
    }
  });

  test("a touch long press shows the hint without opening the menu", async () => {
    const app = await openUnit(unit, { platform: "ios", clock: {} }, { initialClosed: "true" });
    await app.longPress(select(`${unit}-narrow`));
    await app.waitFor(select(`${unit}-narrow-tooltip`));
    expect(app.count(select(`${unit}-narrow-action-review`))).toBe(0);
    await app.clock?.runFor(1800);
    expect(app.shows(select(`${unit}-narrow-tooltip`))).toBe(false);
    await app.press(select(`${unit}-narrow`));
    await app.waitFor(select(`${unit}-narrow-action-review`));
  });

  for (const interaction of interactions) {
    const name = interaction.id.slice(unit.length + 1);
    test(name, async () => {
      const app = await openUnit(unit, name === "keyboard-escape" ? { platform: "linux", clock: {} } : {});
      await play(app, interaction);

      const menuOpen = ["pointer-open", "keyboard-navigate", "keyboard-escape", "narrow-open"].includes(name);
      expect(app.accessibility(select(interaction.from))).toMatchObject({
        role: "button", name: "More actions", disabled: false, expanded: menuOpen,
      });

      const hintVisible = name === "hover-hint" || name === "focus-hint";
      if (hintVisible) {
        expect(app.texts()).toContain("More actions");
      } else if (name !== "keyboard-select") {
        await app.waitFor(select(hint), { state: "gone" });
      }

      const state = messageExtraActionButtonsStates.find((entry) => entry.id === interaction.from);
      for (const action of state?.actions ?? []) {
        const id = `${interaction.from}-action-${action.id}`;
        if (menuOpen) {
          expect(app.accessibility(select(id))).toMatchObject({ role: "menuitem", name: action.label, disabled: false });
        } else {
          await app.waitFor(select(id), { state: "gone" });
        }
        const selected = name === `select-${action.id}` || (name === "keyboard-select" && action.id === "review");
        expect(probeCount(app, id)).toBe(selected ? 1 : 0);
      }
      expect(probeCount(app, `${interaction.from}-frame`)).toBe(0);

      if (name === "keyboard-navigate" || name === "keyboard-escape") {
        const highlighted = name === "keyboard-navigate" ? open : review;
        await app.waitUntil(() => Boolean(app.viewStyle(select(highlighted))?.backgroundColor));
        expect(app.viewStyle(select(highlighted === review ? open : review))?.backgroundColor ?? null).toBeNull();
      }
    });
  }
});
