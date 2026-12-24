import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { fileTreeCrudDialogState } from "../../src/ui/file-tree-crud-dialog.states";
import interactions from "../../units/file-tree-crud-dialog/interactions.json";
import reactDark from "../../units/file-tree-crud-dialog/react.dark.layout.json";
import reactLight from "../../units/file-tree-crud-dialog/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";

const UNIT = "file-tree-crud-dialog";
const BASE = `${UNIT}-base`;
const id = (state: string, part?: string) => `id:${state}${part ? `-${part}` : ""}`;
const calls = (app: App, state: string) =>
  ["open", "onInputChange", "onSubmit", "onClose"].map((handler) => probeCount(app, `${state}:${handler}`));

function openCase(state: string, colorScheme: "light" | "dark" = "light") {
  const { width, height } = fileTreeCrudDialogState(state);
  return openUnit(UNIT, { width, height, colorScheme }, { state });
}

const outcomes = new Map<string, number[]>([
  [`${UNIT}-opened`, [1, 0, 0, 0]],
  [`${UNIT}-name-entered`, [0, 1, 0, 0]],
  [`${UNIT}-enter-submitted`, [0, 1, 1, 0]],
  [`${UNIT}-tab-cancelled`, [0, 0, 0, 1]],
  [`${UNIT}-escape-dismissed`, [0, 0, 0, 1]],
  [`${UNIT}-cancelled`, [0, 0, 0, 1]],
  [`${UNIT}-confirmed`, [0, 0, 1, 0]],
  [`${UNIT}-delete-confirmed`, [0, 0, 1, 0]],
  [`${UNIT}-cancel-hovered`, [0, 0, 0, 0]],
]);

describe("FileTreeCrudDialog", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the reference states have React's heights, fills and text (${scheme})`, async () => {
      const states = new Set<string>(react.nodes.filter((node: { testID: string | null }) => node.testID?.endsWith("-frame")).map((node: { testID: string }) => node.testID.slice(0, -6)));
      expect(states.has(BASE)).toBe(true);
      for (const state of states) {
        const app = await openCase(state, scheme);
        await app.waitFor(id(state, "frame"));
        const dialogPresent = react.nodes.some((node: { testID: string | null }) => node.testID === state);
        expect(dialogPresent).toBe(Boolean(fileTreeCrudDialogState(state).props.activeDialog));
        const nodes = react.nodes.filter((node: { testID: string | null }) => node.testID === state || node.testID?.startsWith(`${state}-`));
        for (const node of nodes) {
          expectReactBox({ id: node.testID, height: app.layout(id(node.testID))?.height, fill: app.viewStyle(id(node.testID))?.backgroundColor ?? null }, {
            id: node.testID, height: node.bounds.height, fill: node.background,
          });
        }
        expectReactTexts(app, nodes);
        if (state === BASE) {
          const cancel = react.nodes.find((node: { testID: string | null }) => node.testID === `${BASE}-cancel`);
          await app.hover(id(BASE, "cancel"));
          expectReactBox({ id: `${BASE}-cancel`, hover: app.viewStyle(id(BASE, "cancel"))?.backgroundColor ?? null }, {
            id: `${BASE}-cancel`, hover: cancel?.states.hover.background,
          });
        }
      }
    });
  }

  for (const { id: result, from, steps } of interactions) {
    test(result, async () => {
      const app = await openCase(from);
      await app.waitFor(id(from, "frame"));
      if (fileTreeCrudDialogState(from).props.activeDialog) await app.waitFor(id(from));
      for (const step of steps) {
        if ("press" in step && step.press) await app.press(id(step.press));
        if ("hover" in step) await app.hover(id(step.hover));
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
        if ("waitFor" in step && step.waitFor) await app.waitFor(id(step.waitFor));
      }
      const expected = outcomes.get(result);
      expect(calls(app, from)).toEqual(expected);
      if (expected?.[3]) await app.waitFor(id(from), { state: "gone" });
      if (expected?.[1]) {
        expect(app.value("label:Name")).toBe("x");
        expect(probeCount(app, `${from}:input:x`)).toBe(1);
      }
      if (expected?.[2]) {
        const { activeDialog, inputValue } = fileTreeCrudDialogState(from).props;
        expect(probeCount(app, `${from}:submit:${activeDialog}:${expected[1] ? "x" : inputValue}`)).toBe(1);
      }
    });
  }

  for (const [suffix, title, description, field, action] of [
    ["base", "Create File", "Create a new file in root", "Name", "Confirm"],
    ["create-file", "Create File", "Create a new file in src", "Name", "Confirm"],
    ["create-folder", "Create Folder", "Create a new folder in src", "Name", "Confirm"],
    ["rename", "Rename", "Rename readme.md", "New name", "Confirm"],
    ["delete", "Delete", "Are you sure you want to delete readme.md? This action cannot be undone.", null, "Delete"],
    ["rtl", "حذف", null, null, "حذف"],
  ] as const) {
    test(`${suffix}: the dialog names its controls and shows the right operation`, async () => {
      const state = `${UNIT}-${suffix}`;
      const app = await openCase(state);
      await app.waitFor(id(state));
      const dialog = app.accessibility("role:dialog");
      expect(dialog?.name).toBe(title);
      if (description) expect(dialog?.description).toBe(description);
      expect(app.accessibility(id(state, "title"))?.role).toBe("header");
      expect(app.accessibility(id(state, "cancel"))).toMatchObject({ role: "button", name: suffix === "rtl" ? "إلغاء" : "Cancel" });
      expect(app.accessibility(id(state, "submit"))).toMatchObject({ role: "button", name: action });
      if (field) {
        expect(app.accessibility(`label:${field}`)?.name).toBe(field);
        expect(app.value(`label:${field}`)).toBe(fileTreeCrudDialogState(state).props.inputValue);
      } else {
        expect(app.count(id(state, "name"))).toBe(0);
      }
    });
  }

  for (const [suffix, submitting] of [["base", false], ["whitespace", false], ["submitting", true], ["delete-submitting", true]] as const) {
    test(`${suffix}: unavailable actions ignore a press`, async () => {
      const state = `${UNIT}-${suffix}`;
      const app = await openCase(state);
      for (const part of submitting ? ["submit", "cancel"] : ["submit"]) {
        expect(app.accessibility(id(state, part))).toMatchObject({ role: "button", disabled: true });
        await expect(app.press(id(state, part))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      }
      expect(calls(app, state)).toEqual([0, 0, 0, 0]);
      if (submitting) {
        expect(app.shows(id(state, "spinner"))).toBe(true);
        expect(app.accessibility(id(state, "submit"))?.name).toBe("");
      }
    });
  }

  test("Enter delegates validation to the caller even when the Confirm button is disabled", async () => {
    const app = await openCase(BASE);
    await app.keyboard.press("enter");
    expect(calls(app, BASE)).toEqual([0, 0, 1, 0]);
    expect(app.enabled(id(BASE, "submit"))).toBe(false);
  });

  test("the close button still works during submission", async () => {
    const state = `${UNIT}-submitting`;
    const app = await openCase(state);
    expect(app.accessibility("label:Close")?.role).toBe("button");
    await app.press("label:Close");
    await app.waitFor(id(state), { state: "gone" });
    expect(calls(app, state)).toEqual([0, 0, 0, 1]);
    expect(app.accessibility(id(state, "open"))).toMatchObject({ role: "button", name: "Create File" });
  });

  test("pressing outside the popup closes it once", async () => {
    const state = `${UNIT}-delete`;
    const app = await openCase(state);
    await app.press(id(state, "backdrop"), { position: { x: 8, y: 8 } });
    await app.waitFor(id(state), { state: "gone" });
    expect(calls(app, state)).toEqual([0, 0, 0, 1]);
  });

  test("the narrow frame keeps the long name editable and stacks the actions", async () => {
    const state = `${UNIT}-narrow`;
    const app = await openCase(state);
    expect(app.value("label:New name")).toBe(fileTreeCrudDialogState(state).props.inputValue);
    expect(app.layout(id(state))?.width).toBe(358);
    expect(app.layout(id(state, "submit"))?.y).toBeLessThan(app.layout(id(state, "cancel"))?.y ?? 0);
  });
});
