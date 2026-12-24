import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { choicePickerError, choicePickerGallery, choicePickerID } from "../../src/ui/source-board-choice-picker.states";
import interactions from "../../units/source-board-choice-picker/interactions.json";
import reactDark from "../../units/source-board-choice-picker/react.dark.layout.json";
import reactLight from "../../units/source-board-choice-picker/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

type Step = { press?: string; hover?: string; key?: string; type?: string; text?: string; waitFor?: string };

const unit = "source-board-choice-picker";
const byID = (id: string) => `id:${id}`;
const keys = new Map([["ArrowDown", "down"], ["ArrowUp", "up"], ["Control+n", "ctrl+n"], ["Control+p", "ctrl+p"]]);
const row = (id: string, choice: string) => byID(`${id}-row-${choice}`);
const open = (state: string) => openUnit(unit, {}, { state });

const commit = (app: App, id: string, expected?: string) => {
  expect(probeCount(app, `${id}:commit`)).toBe(expected === undefined ? 0 : 1);
  if (expected !== undefined) expect(probeCount(app, `${id}:commit:${expected}`)).toBe(1);
};

async function gone(app: App, id: string, part = "popup") {
  await app.waitUntil(() => !app.shows(byID(`${id}-${part}`)));
}

describe("SourceBoardChoicePicker", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      const ready = choicePickerID("ready");
      await app.waitFor(row(ready, "build"));
      const ids = [
        ...choicePickerGallery.map(({ id }) => id),
        `${ready}-popup`, `${ready}-search`, `${ready}-list`,
        ...["archived", "build", "design", "release"].map(id => `${ready}-row-${id}`),
      ];
      for (const id of ids) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        expect(expected?.testID).toBe(id);
        expectReactBox({ id, height: app.layout(byID(id))?.height, fill: app.viewStyle(byID(id))?.backgroundColor ?? null }, {
          id, height: expected?.bounds.height, fill: expected?.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(unit);
    await app.waitFor(row(choicePickerID("ready"), "build"));
    const expected = reactLight.nodes.flatMap((node: { text?: string | null }) => node.text ? [node.text] : []);
    expect(expected).toContain("Archived");
    for (const text of expected) expect(app.texts()).toContain(text);
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const id = interaction.from;
      const action = interaction.id.slice(unit.length + 1);
      const app = await open(id);
      const isDisabled = action.includes("disabled") || action.includes("busy");
      const steps: readonly Step[] = interaction.steps;
      let typingInto: string | undefined;
      for (const step of steps) {
        if (step.press === id && action === "reopened-by-keyboard") {
          // The test host's press leaves the keyboard focus alone, and closing gives it back to where it was.
          await app.keyboard.press("tab");
          await app.keyboard.press("enter");
        } else if (step.press?.endsWith("-search")) {
          // A field is no button for the test host; typing puts the cursor in it.
          expect(app.count(byID(step.press))).toBe(1);
          typingInto = step.press;
        } else if (step.press !== undefined) {
          if (isDisabled) {
            await expect(app.press(byID(step.press))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
          } else {
            await app.press(byID(step.press));
          }
        } else if (step.hover !== undefined) {
          await app.hover(byID(step.hover));
        } else if (typingInto && step.key?.length === 1) {
          await app.type(byID(typingInto), step.key);
        } else if (step.key !== undefined) {
          await app.keyboard.press(keys.get(step.key) ?? step.key.toLowerCase());
        } else if (step.type !== undefined) {
          await app.type(byID(step.type), step.text ?? "");
        } else if (step.waitFor !== undefined) {
          await app.waitFor(byID(step.waitFor));
        }
      }
      if (isDisabled) {
        expect(app.accessibility(byID(id))).toMatchObject({ role: "button", label: "Edit labels", disabled: true });
        expect(probeCount(app, `${id}:load`)).toBe(0);
        expect(app.shows(byID(`${id}-popup`))).toBe(false);
        expect(app.shows(byID(`${id}-sheet`))).toBe(false);
      } else {
        expect(probeCount(app, `${id}:load`)).toBe(
          action === "tooltip-shown" ? 0 : action === "reopened-by-keyboard" ? 2 : 1,
        );
      }
      switch (action) {
        case "tooltip-shown":
          expect(app.texts()).toContain("Edit labels");
          break;
        case "pointer-highlight":
        case "keyboard-highlight":
          expect(app.accessibility(row(id, "design"))).toMatchObject({ role: "option", label: "Design", selected: true });
          expect(app.accessibility(row(id, "archived"))?.selected).toBe(false);
          break;
        case "multi-draft":
          expect(app.shows(row(id, "design-check"))).toBe(true);
          expect(app.shows(row(id, "build-check"))).toBe(true);
          expect(app.accessibility(row(id, "design"))?.selected).toBe(true);
          expect(app.shows(byID(`${id}-popup`))).toBe(true);
          break;
        case "multi-committed":
          await gone(app, id);
          commit(app, id, "archived,design");
          return;
        case "outside-dismissed":
          await gone(app, id);
          expect(probeCount(app, choicePickerID("outside"))).toBe(1);
          commit(app, id, "archived,build,release");
          return;
        case "keyboard-picked":
          await gone(app, id);
          expect(app.shows(row(id, "archived"))).toBe(false);
          commit(app, id, "design");
          return;
        case "reopened-by-keyboard":
          expect(app.value(byID(`${id}-search`))).toBe("");
          expect(app.accessibility(row(id, "archived"))?.selected).toBe(true);
          break;
        case "tab-dismissed":
          await gone(app, id);
          break;
        case "filtered":
        case "sheet-filtered":
          expect(app.shows(row(id, "build"))).toBe(false);
          expect(app.shows(row(id, "archived"))).toBe(false);
          expect(app.texts()).toContain(action === "filtered" ? "Design" : "Release");
          break;
        case "no-matches":
          expect(app.texts()).toContain("No labels found");
          expect(app.shows(row(id, "build"))).toBe(false);
          break;
        case "merged":
          await gone(app, id);
          commit(app, id, "build,design,external");
          return;
        case "end-revealed":
          await app.waitUntil(() => app.layout(row(id, "label-20"))?.clipped === false);
          expect(app.accessibility(row(id, "label-20"))?.selected).toBe(true);
          break;
        case "sheet-committed":
          await gone(app, id, "sheet");
          commit(app, id, "archived,build,design");
          return;
        case "sheet-single-committed":
          await gone(app, id, "sheet");
          commit(app, id, "release");
          return;
      }
      commit(app, id);
    });
  }

  test("desktop exposes a named combobox, list and options", async () => {
    const id = choicePickerID("ready");
    const app = await open(id);
    await app.waitFor(row(id, "design"));
    expect(app.accessibility(byID(id))).toMatchObject({ role: "button", label: "Edit labels", disabled: false });
    expect(app.accessibility(byID(`${id}-popup`))).toMatchObject({ role: "dialog", label: "Edit labels" });
    expect(app.accessibility(byID(`${id}-search`))).toMatchObject({ role: "combobox", label: "Search labels", expanded: true });
    expect(app.accessibility(byID(`${id}-list`))).toMatchObject({ role: "listbox", label: "Edit labels" });
    for (const [choice, label] of [["archived", "Archived"], ["build", "Build"], ["design", "Design"], ["release", "Release"]]) {
      expect(app.accessibility(row(id, choice))).toMatchObject({ role: "option", label, selected: choice === "archived" });
    }
    expect(app.texts()).not.toContain("Old build label");
    expect(app.shows(row(id, "archived-check"))).toBe(true);
    expect(app.shows(row(id, "build-check"))).toBe(true);
    expect(app.shows(row(id, "design-check"))).toBe(false);
  });

  test("sheet exposes a named dialog, editable search, close and choice buttons", async () => {
    const id = choicePickerID("sheet-open");
    const app = await open(id);
    await app.waitFor(row(id, "build"));
    expect(app.accessibility(byID(`${id}-sheet`))).toMatchObject({ role: "dialog", label: "Edit labels" });
    expect(app.accessibility("id:panel-close")).toMatchObject({ role: "button", label: "Close" });
    expect(app.accessibility("label:Search labels")?.label).toBe("Search labels");
    expect(app.value(byID(`${id}-search`))).toBe("");
    for (const [choice, name] of [["archived", "Archived"], ["build", "Build"], ["design", "Design"], ["release", "Release"]]) {
      expect(app.accessibility(row(id, choice))).toMatchObject({ role: "button", name });
    }
  });

  for (const sheet of ["", "sheet-"]) {
    for (const status of ["loading", "empty", "error"]) {
      test(`${sheet}${status} shows the corresponding status instead of choices`, async () => {
        const id = choicePickerID(`${sheet}${status}-open`);
        const app = await open(id);
        await app.waitFor(byID(`${id}-${status}`));
        expect(app.shows(row(id, "build"))).toBe(false);
        expect(probeCount(app, `${id}:load`)).toBe(1);
        if (status === "empty") expect(app.texts()).toContain("No labels found");
        if (status === "error") {
          expect(app.accessibility(byID(`${id}-error`))?.role).toBe("alert");
          expect(app.texts()).toContain("Could not load the list");
          expect(app.texts()).toContain(choicePickerError);
        }
      });
    }
  }

  test("reversing a draft leaves the selection alone", async () => {
    const id = choicePickerID("ready");
    const app = await open(id);
    await app.waitFor(row(id, "design"));
    await app.press(row(id, "design"));
    await app.press(row(id, "design"));
    await app.keyboard.press("escape");
    await gone(app, id);
    commit(app, id);
  });

  test("Enter and Escape do not act on choices during IME composition", async () => {
    const id = choicePickerID("single-open");
    const app = await open(id);
    await app.waitFor(row(id, "design"));
    await app.compose(byID(`${id}-search`), "に");
    await app.keyboard.press("enter");
    expect(app.shows(byID(`${id}-popup`))).toBe(true);
    commit(app, id);
    await app.keyboard.press("escape");
    expect(app.shows(byID(`${id}-popup`))).toBe(true);
    await app.compose(byID(`${id}-search`), "");
    await app.keyboard.press("escape");
    await gone(app, id);
    commit(app, id);
  });

  test("a narrow viewport caps the popover, and RTL renders translated search and rows", async () => {
    const narrow = choicePickerID("narrow-open");
    const app = await openUnit(unit, { width: 220 }, { state: narrow });
    await app.waitFor(row(narrow, "build"));
    expect(app.layout(byID(`${narrow}-popup`))?.width).toBe(188);
    expect(app.layout(row(narrow, "design"))?.height).toBe(app.layout(row(narrow, "build"))?.height);

    const rtl = choicePickerID("rtl-open");
    const rtlApp = await open(rtl);
    await rtlApp.waitFor(row(rtl, "build"));
    expect(rtlApp.accessibility(byID(`${rtl}-search`))?.label).toBe("البحث في التسميات");
    expect(rtlApp.accessibility(row(rtl, "build"))?.label).toBe("البناء");
  });

  test("a finger held on the picker shows its hint, and lifting it does not open the choices", async () => {
    const base = choicePickerID("base");
    const app = await openUnit(unit, { platform: "ios", clock: {} }, { state: base });
    const button = byID(base);
    await app.dragAndHold(button, { x: 0 }, { hold: 650 });
    expect(app.shows(`${button}-tooltip`)).toBe(true);
    await app.drop();
    expect(app.count(`${button}-row-build`)).toBe(0);
    await app.press(button);
    expect(app.count(`${button}-row-build`)).toBe(1);
  });
});
