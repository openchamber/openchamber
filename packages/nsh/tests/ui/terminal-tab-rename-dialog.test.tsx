import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { t } from "../../src/lib/i18n";
import { TERMINAL_RENAME_UNIT, terminalRenameState, terminalTabRenameDialogStates } from "../../src/ui/terminal-tab-rename-dialog.states";
import type { TerminalTabRenameDialogState } from "../../src/ui/terminal-tab-rename-dialog.states";
import interactions from "../../units/terminal-tab-rename-dialog/interactions.json";
import reactDark from "../../units/terminal-tab-rename-dialog/react.dark.layout.json";
import reactLight from "../../units/terminal-tab-rename-dialog/react.light.layout.json";
import { headless, openUnit, probeCount } from "../helpers/open-unit";

const base = terminalRenameState().id;
const id = (testID: string) => `id:${testID}`;
const field = (state: string) => id(`${state}-field`);
const save = (state: string) => id(`${state}-save`);

function openState(state: TerminalTabRenameDialogState, colorScheme: "light" | "dark" = "light") {
  return openUnit(TERMINAL_RENAME_UNIT, { width: state.width, height: state.height, colorScheme }, { state: state.id });
}

function expectCallbacks(app: App, from: string, close: number, rename?: string) {
  expect(probeCount(app, `${from}:close`)).toBe(close);
  expect(probeCount(app, `${from}:rename`)).toBe(rename === undefined ? 0 : 1);
  if (rename !== undefined) {
    const calls = (app.storage()[PROBE_KEY] ?? "").split("\n");
    expect(calls).toEqual([`${from}:rename`, `${from}:label:${rename}`, `${from}:close`]);
  }
}

type ReferenceNode = {
  testID: string | null;
  bounds: { height: number };
  background: string | null;
  text?: string | null;
  states: { hover: { background: string | null } };
};

describe("TerminalTabRenameDialog", () => {
  for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    const nodes: ReferenceNode[] = reference.nodes;
    test(`the panel and controls match React's height, fill and text in ${scheme}`, async () => {
      const app = await openState(terminalRenameState(), scheme);
      const texts = app.texts();
      for (const suffix of ["", "-header", "-title", "-field", "-footer", "-cancel", "-save", "-close"]) {
        const testID = `${base}${suffix}`;
        const expected = nodes.find((node) => node.testID === testID);
        if (!expected) throw new Error(`React reference is missing ${testID}`);
        expectReactBox({ testID, height: app.layout(id(testID))?.height, fill: app.viewStyle(id(testID))?.backgroundColor ?? null }, {
          testID, height: expected.bounds.height, fill: expected.background,
        });
        if (expected.text && suffix !== "-field" && suffix !== "-close") expect(texts).toContain(expected.text);
      }
    });

    test(`Rename's hover fill matches React in ${scheme}`, async () => {
      const app = await openState(terminalRenameState(), scheme);
      const expected = nodes.find((node) => node.testID === `${base}-save`);
      if (!expected) throw new Error("React reference is missing the Rename button");
      await app.hover(save(base));
      expectReactBox({ id: `${base}-save`, hover: app.viewStyle(save(base))?.backgroundColor ?? null }, {
        id: `${base}-save`, hover: expected.states.hover.background,
      });
    });
  }

  for (const state of terminalTabRenameDialogStates) {
    test(`${state.id} renders its label and enabled state`, async () => {
      const app = await openState(state);
      await app.waitFor(id(`${state.id}-trigger`));
      const { currentLabel } = state.props;
      if (currentLabel === null) {
        expect(app.layout(id(state.id))).toBeNull();
        expect(app.accessibility("role:dialog")).toBeNull();
        return;
      }
      expect(app.layout(id(state.id))).not.toBeNull();
      expect(app.value(field(state.id))).toBe(currentLabel);
      expect(app.enabled(save(state.id))).toBe(Boolean(currentLabel.trim()));
      expect(app.layout(field(state.id))?.height).toBe(32);
      expect(app.layout(save(state.id))?.height).toBe(28);
      if (state.locale === "ar") {
        expect(app.accessibility("role:dialog")?.name).toBe("إعادة تسمية الطرفية");
        expect(app.accessibility("label:اسم الطرفية")?.name).toBe("اسم الطرفية");
        expect(app.accessibility(save(state.id))?.name).toBe("إعادة تسمية");
        expect(app.accessibility(id(`${state.id}-close`))).toMatchObject({ role: "button", name: "إغلاق" });
        expect(app.layout(save(state.id))?.x).toBe(app.layout(id(`${state.id}-footer`))?.x);
      }
      if (state.props.bottomSheet) {
        const popup = app.layout(id(state.id));
        expect((popup?.y ?? 0) + (popup?.height ?? 0)).toBe(state.height);
      }
      if (state.id === `${TERMINAL_RENAME_UNIT}-narrow`) {
        expect(app.layout(id(state.id))?.width).toBe(state.width - 32);
        expect((app.layout(save(state.id))?.y ?? 0) < (app.layout(id(`${state.id}-cancel`))?.y ?? 0)).toBe(true);
      }
    });
  }

  test("announces the dialog, title, text input and all actions", async () => {
    const app = await openState(terminalRenameState());
    expect(app.accessibility("role:dialog")?.name).toBe("Rename terminal");
    expect(app.accessibility(id(`${base}-title`))?.role).toBe("header");
    const input = app.accessibility("label:Terminal name");
    expect(input?.name).toBe("Terminal name");
    expect(input?.disabled).toBe(false);
    if (headless(app)) expect(input?.role ?? null).toBeNull();
    for (const [button, name] of [[save(base), "Rename"], [id(`${base}-cancel`), "Cancel"], [id(`${base}-close`), t("dialog.common.actions.close")]]) {
      const control = app.accessibility(button);
      expect({ role: control?.role, name: control?.name, disabled: control?.disabled }).toEqual({ role: "button", name, disabled: false });
    }
    await app.press(id(`${base}-close`));
    expectCallbacks(app, base, 1);
    expect(app.shows(id(base))).toBe(false);
  });

  test("the opened name is selected, so typing replaces it as in React", async () => {
    const app = await openState(terminalRenameState());
    // Headless inputs keep no selection of their own and append what is typed.
    if (headless(app)) return;
    await app.type(field(base), "Release");
    expect(app.value(field(base))).toBe("Release");
  });

  test("pressing outside closes without renaming", async () => {
    const app = await openState(terminalRenameState());
    await app.press(id(`${base}-backdrop`), { position: { x: 8, y: 8 } });
    expectCallbacks(app, base, 1);
    expect(app.shows(id(base))).toBe(false);
  });

  for (const interaction of interactions) {
    const { from, steps } = interaction;
    const outcome = interaction.id.slice(TERMINAL_RENAME_UNIT.length + 1);
    test(outcome, async () => {
      const app = await openState(terminalRenameState(from));
      for (const step of steps) {
        if ("press" in step && step.press !== undefined) {
          if (outcome === "disabled-press") {
            expect(app.accessibility(save(from))?.disabled).toBe(true);
            await expect(app.press(id(step.press))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
          } else {
            await app.press(id(step.press));
          }
        } else if ("hover" in step) await app.hover(id(step.hover));
        else if ("focus" in step && step.focus !== undefined) await app.type(id(step.focus), "");
        else if ("key" in step && step.key !== undefined) await app.keyboard.press(step.key.toLowerCase());
        else if ("type" in step && step.type !== undefined) await app.type(id(step.type), step.text);
        else if ("waitFor" in step && step.waitFor !== undefined) await app.waitFor(id(step.waitFor));
      }

      switch (outcome) {
        case "opened":
          expect(app.value(field(from))).toBe("Build");
          expectCallbacks(app, from, 0);
          break;
        case "typed":
          expect(app.value(field(from))).toBe("  Release  ");
          expect(app.enabled(save(from))).toBe(true);
          expectCallbacks(app, from, 0);
          break;
        case "reopened":
          expect(app.value(field(from))).toBe("");
          expect(app.enabled(save(from))).toBe(false);
          expectCallbacks(app, from, 1);
          break;
        case "saved":
        case "enter-saved":
          expect(app.shows(id(from))).toBe(false);
          expectCallbacks(app, from, 1, outcome === "saved" ? "Build" : "Release");
          break;
        case "cancel-focus":
          await app.keyboard.press("enter");
          expect(app.shows(id(from))).toBe(false);
          expectCallbacks(app, from, 1);
          break;
        case "save-hover":
        case "disabled-press":
          expect(app.shows(id(from))).toBe(true);
          expectCallbacks(app, from, 0);
          break;
        default:
          expect(app.shows(id(from))).toBe(false);
          expectCallbacks(app, from, 1);
      }
    });
  }
});
