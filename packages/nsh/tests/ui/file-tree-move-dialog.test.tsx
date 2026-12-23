import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { fileTreeMoveDialogState } from "../../src/ui/file-tree-move-dialog.states";
import interactions from "../../units/file-tree-move-dialog/interactions.json";
import reactDark from "../../units/file-tree-move-dialog/react.dark.layout.json";
import reactLight from "../../units/file-tree-move-dialog/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactBox } from "../helpers/react-box";
import { expectHeightsAndFills } from "../helpers/reference-a";

const unit = "file-tree-move-dialog";
const selector = (id: string, part?: string) => `id:${part ? `${id}-${part}` : id}`;
const references = [["light", reactLight], ["dark", reactDark]] as const;
const keys = { Enter: "return", Escape: "escape", Space: "space", Tab: "tab" };

async function play(app: App, steps: (typeof interactions)[number]["steps"]) {
  for (const step of steps) {
    if ("press" in step && step.press) await app.press(selector(step.press));
    else if ("hover" in step) await app.hover(selector(step.hover));
    else if ("waitFor" in step && step.waitFor) await app.waitFor(selector(step.waitFor));
    else if ("key" in step && step.key) {
      const key = Object.entries(keys).find(([name]) => name === step.key)?.[1];
      if (!key) throw new Error(`Unsupported key: ${step.key}`);
      await app.keyboard.press(key);
    }
  }
}

describe("FileTreeMoveDialog", () => {
  for (const [colorScheme, react] of references) {
    test(`matches React's heights, fills and text in ${colorScheme}`, async () => {
      const app = await openUnit(unit, { colorScheme });
      expectHeightsAndFills(app, react);
      const texts = app.texts();
      for (const node of react.nodes) if (node.text) expect(texts).toContain(node.text);
    });
  }

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const { id, from, steps } = interaction;
      const app = await openUnit(from, fileTreeMoveDialogState(from).viewport);
      await play(app, steps);
      const cancelled = id.endsWith("cancelled") || id.endsWith("escaped");
      const confirmed = id.endsWith("confirmed");
      const checked = id.endsWith("-pressed") || id.endsWith("keyboard-checked");
      const cleared = id.endsWith("box-cleared");
      expect(probeCount(app, `${from}:cancel`)).toBe(Number(cancelled));
      expect(probeCount(app, `${from}:confirm`)).toBe(Number(confirmed));
      expect(probeCount(app, `${from}:preference:false`)).toBe(Number(checked));
      expect(probeCount(app, `${from}:preference:true`)).toBe(Number(cleared));

      if (cancelled || confirmed) {
        await app.waitFor(selector(from), { state: "gone" });
      } else {
        expect(app.shows(selector(from))).toBe(true);
        expect(app.accessibility(selector(from, "checkbox"))?.checked).toBe(checked ? "true" : "false");
        expect(app.shows(selector(from, "checkbox-mark"))).toBe(checked);
      }

      const hovered = steps.find((step) => "hover" in step)?.hover;
      if (hovered) {
        const expected = reactLight.nodes.find((node: { testID: string }) => node.testID === hovered);
        expectReactBox({ id: hovered, hover: app.viewStyle(selector(hovered))?.backgroundColor ?? null }, {
          id: hovered, hover: expected?.states?.hover?.background ?? null,
        });
      }
    });
  }

  test("names the dialog, its destination, both actions and the checkbox", async () => {
    const app = await openUnit(unit);
    expect(app.accessibility("role:dialog")).toMatchObject({
      role: "dialog", name: "Move", description: "Move report.md into docs/archive?",
    });
    expect(app.accessibility(selector(unit, "checkbox"))).toMatchObject({
      role: "checkbox", name: "Don't ask again", checked: "false",
    });
    expect(app.accessibility(selector(unit, "cancel"))).toMatchObject({ role: "button", name: "Cancel" });
    expect(app.accessibility(selector(unit, "confirm"))).toMatchObject({ role: "button", name: "Move" });
    expect(app.count("label:Close")).toBe(0);
  });

  test("shows the project name for a move to the root and reads the stored preference", async () => {
    const id = `${unit}-checked`;
    const app = await openUnit(id);
    expect(app.accessibility("role:dialog")?.description).toBe("Move archive into project?");
    expect(app.accessibility(selector(id, "checkbox"))?.checked).toBe("true");
    expect(app.shows(selector(id, "checkbox-mark"))).toBe(true);
  });

  test("pressing outside cancels without changing the preference", async () => {
    const app = await openUnit(unit);
    await app.press(selector(unit, "backdrop"), { position: { x: 8, y: 8 } });
    await app.waitFor(selector(unit), { state: "gone" });
    expect(probeCount(app, `${unit}:cancel`)).toBe(1);
    expect(probeCount(app, `${unit}:confirm`)).toBe(0);
    expect(probeCount(app, `${unit}:preference:false`)).toBe(0);
  });

  test("with no pending move there are no controls to press", async () => {
    const id = `${unit}-closed`;
    const app = await openUnit(id);
    expect(app.count("role:dialog")).toBe(0);
    await expect(app.press(selector(id, "confirm"))).rejects.toMatchObject({ code: "ERR_NSH_TEST_NOT_FOUND" });
    await expect(app.press(selector(id, "cancel"))).rejects.toMatchObject({ code: "ERR_NSH_TEST_NOT_FOUND" });
    expect(probeCount(app, `${id}:confirm`) + probeCount(app, `${id}:cancel`)).toBe(0);
  });

  test("a narrow desktop puts the action row above the preference", async () => {
    const state = fileTreeMoveDialogState(`${unit}-narrow`);
    const app = await openUnit(state.id, state.viewport);
    expect(app.layout(selector(state.id))?.width).toBe(state.viewport.width - 32);
    expect((app.layout(selector(state.id, "actions"))?.y ?? 0) < (app.layout(selector(state.id, "preference"))?.y ?? 0)).toBe(true);
  });

  test("scrolling a long description in a short window reaches the Move action", async () => {
    const state = fileTreeMoveDialogState(`${unit}-overflow`);
    const app = await openUnit(state.id, state.viewport);
    await app.scroll(selector(state.id, "description"), 1000);
    await app.press(selector(state.id, "confirm"));
    expect(probeCount(app, `${state.id}:confirm`)).toBe(1);
  });

  test("Arabic mirrors the footer and keeps both long path values in the translated sentence", async () => {
    const state = fileTreeMoveDialogState(`${unit}-rtl`);
    const app = await openUnit(state.id, state.viewport);
    await app.waitFor(selector(state.id));
    const dialog = app.accessibility("role:dialog");
    expect(dialog?.name).not.toBe("Move");
    expect(dialog?.description).toContain("quarterly implementation report.md");
    expect(dialog?.description).toContain("documentation/previous release notes");
    expect((app.layout(selector(state.id, "actions"))?.x ?? 0) < (app.layout(selector(state.id, "preference"))?.x ?? 0)).toBe(true);
  });
});
