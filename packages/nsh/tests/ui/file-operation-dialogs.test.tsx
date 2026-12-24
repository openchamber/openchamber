import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { FILE_OPERATION_FRAME_HEIGHT, fileOperationDialogsStates } from "../../src/ui/file-operation-dialogs.states";
import interactions from "../../units/file-operation-dialogs/interactions.json";
import reactDark from "../../units/file-operation-dialogs/react.dark.layout.json";
import reactLight from "../../units/file-operation-dialogs/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactBox } from "../helpers/react-box";
import { expectHeightsAndFills } from "../helpers/reference-a";

const unit = "file-operation-dialogs";
// The test host gives every letter one width, so these Arabic descriptions take another line here than in React and
// in the app. Their boxes are compared with that line added, up to the dialog's largest height.
const wrapped = [`${unit}-narrow`, `${unit}-rtl`];
const DESCRIPTION_LINE = 18;
const selector = (id: string, part: string) => `id:${id}-${part}`;
const openCase = (id: string) => openUnit(unit, {}, { case: id });

async function replay(app: App, steps: (typeof interactions)[number]["steps"]) {
  for (const step of steps) {
    if ("press" in step && step.press) await app.press(`id:${step.press}`);
    else if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
    else if ("key" in step && step.key) await app.keyboard.press(step.key === "Enter" ? "return" : step.key.toLowerCase());
    else if ("type" in step && step.type) await app.type(`id:${step.type}`, step.text);
    else if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
  }
}

describe("File operation dialogs", () => {
  for (const [colorScheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every open state and its controls match React's heights and fills (${colorScheme})`, async () => {
      const app = await openUnit(unit, { colorScheme });
      await app.waitFor(selector(`${unit}-rtl`, "title"));
      for (const { id, props } of fileOperationDialogsStates) {
        expect(app.count(selector(id, "frame"))).toBe(1);
        const parts = props.activeDialog === null ? [] : ["backdrop", "header", "title", "description", "footer", "cancel", "confirm"];
        if (props.activeDialog && props.activeDialog !== "delete") parts.push("input");
        if (props.isDialogSubmitting) parts.push("spinner");
        const ids = [`${id}-frame`, ...parts.map((part) => `${id}-${part}`)];
        if (props.activeDialog) ids.push(id);
        else expect(react.nodes.some((node: { testID: string }) => node.testID === id)).toBe(false);
        for (const expected of ids) {
          expect(react.nodes.filter((node: { testID: string }) => node.testID === expected)).toHaveLength(1);
        }
        expect(app.count(`id:${id}`)).toBe(props.activeDialog === null ? 0 : 1);
        if (!wrapped.includes(id)) {
          expectHeightsAndFills(app, react, ids);
          continue;
        }
        const around = [id, `${id}-header`, `${id}-description`];
        expectHeightsAndFills(app, react, ids.filter((part) => !around.includes(part)));
        const heightInReact = (part: string) => react.nodes.find((node: { testID: string }) => node.testID === part)?.bounds.height ?? Number.NaN;
        const text = app.layout(`id:${id}-description`)?.height ?? Number.NaN;
        expect(text % DESCRIPTION_LINE).toBe(0);
        const extra = text - heightInReact(`${id}-description`);
        for (const part of around) {
          const height = Math.min(heightInReact(part) + extra, FILE_OPERATION_FRAME_HEIGHT - 32);
          expectReactBox({ id: part, height: app.layout(`id:${part}`)?.height, fill: app.viewStyle(`id:${part}`)?.backgroundColor ?? null }, {
            id: part, height, fill: react.nodes.find((node: { testID: string }) => node.testID === part)?.background ?? null,
          });
        }
      }
    });

    test(`the action buttons show the reference hover fill (${colorScheme})`, async () => {
      const id = `${unit}-base`;
      const app = await openUnit(unit, { colorScheme }, { case: id });
      for (const part of ["confirm", "cancel"]) {
        const expected = react.nodes.find((node: { testID: string }) => node.testID === `${id}-${part}`);
        const interaction = interactions.find(({ id: name }) => name === `${unit}-${part}-hovered`);
        expect(expected).toBeDefined();
        expect(interaction).toBeDefined();
        if (!expected || !interaction) continue;
        await replay(app, interaction.steps);
        expectReactBox({ id: `${id}-${part}`, hover: app.viewStyle(selector(id, part))?.backgroundColor ?? null }, {
          id: `${id}-${part}`, hover: expected.states.hover.background,
        });
      }
    });
  }

  test("renders the reference dialog titles, descriptions, and button texts", async () => {
    const app = await openUnit(unit);
    await app.waitFor(selector(`${unit}-rtl`, "title"));
    const texts = app.texts();
    const textNodes = reactLight.nodes.filter((node: { text: string | null }) => node.text);
    expect(textNodes.length).toBeGreaterThan(0);
    for (const node of textNodes) expect(texts).toContain(node.text);
  });

  for (const interaction of interactions.filter(({ id }) => !id.endsWith("-hovered"))) {
    test(interaction.id, async () => {
      const { id, from, steps } = interaction;
      const app = await openCase(from);
      await replay(app, steps);
      const submits = probeCount(app, `${from}:onDialogSubmit`);
      const closes = probeCount(app, `${from}:onClose`);

      switch (id.slice(unit.length + 1)) {
        case "open":
        case "keyboard-open":
          expect(app.shows(`id:${from}`)).toBe(true);
          await app.keyboard.press("a");
          expect(app.value(selector(from, "input"))).toBe("a");
          expect(submits + closes).toBe(0);
          break;
        case "edited":
          expect(app.value(selector(from, "input"))).toBe("a");
          expect(app.enabled(selector(from, "confirm"))).toBe(true);
          expect(probeCount(app, `${from}:onDialogInputChange`)).toBe(1);
          expect(probeCount(app, `${from}:value:a`)).toBe(1);
          expect(submits + closes).toBe(0);
          break;
        case "empty-enter":
          expect(app.enabled(selector(from, "confirm"))).toBe(false);
          expect(app.shows(`id:${from}`)).toBe(true);
          expect({ submits, closes }).toEqual({ submits: 1, closes: 0 });
          await app.keyboard.press("a");
          expect(app.value(selector(from, "input"))).toBe("a");
          break;
        case "enter-submit":
        case "confirmed":
        case "delete-confirmed":
        case "keyboard-confirm":
          await app.waitFor(`id:${from}`, { state: "gone" });
          expect({ submits, closes }).toEqual({ submits: 1, closes: 0 });
          break;
        default:
          await app.waitFor(`id:${from}`, { state: "gone" });
          expect({ submits, closes }).toEqual({ submits: 0, closes: 1 });
      }
    });
  }

  test("the modal is named and described; text and destructive controls have their proper labels", async () => {
    const rename = `${unit}-rename`;
    const app = await openCase(rename);
    expect(app.accessibility("role:dialog")).toMatchObject({ name: "Rename", description: "Rename report.md" });
    expect(app.accessibility(selector(rename, "title"))?.role).toBe("header");
    const input = app.accessibility("label:New name");
    expect(input?.name).toBe("New name");
    if (input?.role) expect(input.role).toBe("textbox");
    expect(app.value("label:New name")).toBe("report.md");
    expect(app.accessibility(selector(rename, "cancel"))).toMatchObject({ role: "button", name: "Cancel", disabled: false });
    expect(app.accessibility(selector(rename, "confirm"))).toMatchObject({ role: "button", name: "Confirm", disabled: false });
    expect(app.accessibility("label:Close")).toMatchObject({ role: "button", name: "Close", disabled: false });
    await app.press("label:Close");
    await app.waitFor(`id:${rename}`, { state: "gone" });
    expect(probeCount(app, `${rename}:onClose`)).toBe(1);

    const remove = `${unit}-delete`;
    const deleteApp = await openCase(remove);
    expect(deleteApp.count(selector(remove, "input"))).toBe(0);
    expect(deleteApp.accessibility(selector(remove, "confirm"))).toMatchObject({ role: "button", name: "Delete", disabled: false });
    await deleteApp.keyboard.press("return");
    expect(probeCount(deleteApp, `${remove}:onClose`)).toBe(1);
    expect(probeCount(deleteApp, `${remove}:onDialogSubmit`)).toBe(0);
  });

  test("a backdrop press dismisses the modal once", async () => {
    const id = `${unit}-base`;
    const app = await openCase(id);
    await app.press(selector(id, "backdrop"), { position: { x: 4, y: 4 } });
    await app.waitFor(`id:${id}`, { state: "gone" });
    expect(probeCount(app, `${id}:onClose`)).toBe(1);
    expect(probeCount(app, `${id}:onDialogSubmit`)).toBe(0);
  });

  for (const name of ["empty", "whitespace", "submitting", "delete-submitting"]) {
    test(`${name}: disabled actions take no presses`, async () => {
      const id = `${unit}-${name}`;
      const app = await openCase(id);
      const submitting = name.endsWith("submitting");
      const confirm = selector(id, "confirm");
      const cancel = selector(id, "cancel");
      expect(app.accessibility(confirm)).toMatchObject({ name: submitting ? "" : "Confirm", role: "button", disabled: true });
      expect(app.accessibility(cancel)).toMatchObject({ name: "Cancel", role: "button", disabled: submitting });
      await expect(app.press(confirm)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      if (submitting) {
        expect(app.shows(selector(id, "spinner"))).toBe(true);
        await expect(app.press(cancel)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      }
      expect(probeCount(app, `${id}:onDialogSubmit`)).toBe(0);
      expect(probeCount(app, `${id}:onClose`)).toBe(0);
      expect(app.shows(`id:${id}`)).toBe(true);
    });
  }

  test("while submitting, the editable input still passes Enter to the owner", async () => {
    const id = `${unit}-submitting`;
    const app = await openCase(id);
    expect(app.enabled(selector(id, "input"))).toBe(true);
    await app.keyboard.press("return");
    expect(probeCount(app, `${id}:onDialogSubmit`)).toBe(1);
    expect(app.shows(`id:${id}`)).toBe(true);
  });

  test("narrow desktop viewports stack the actions with Cancel below Delete", async () => {
    const id = `${unit}-narrow`;
    const app = await openUnit(unit, { width: 390 }, { case: id });
    const cancel = app.layout(selector(id, "cancel"));
    const confirm = app.layout(selector(id, "confirm"));
    expect(cancel?.y).toBeGreaterThan(confirm?.y ?? Number.POSITIVE_INFINITY);
  });

  test("the Arabic rename keeps the long value and puts Confirm at the left end", async () => {
    const id = `${unit}-rtl`;
    const app = await openCase(id);
    await app.waitFor(selector(id, "title"));
    expect(app.accessibility("role:dialog")?.name).toBe("إعادة تسمية");
    expect(app.accessibility("label:الاسم الجديد")?.name).toBe("الاسم الجديد");
    expect(app.value(selector(id, "input"))).toBe(fileOperationDialogsStates.find((state) => state.id === id)?.props.dialogInputValue);
    const confirm = app.layout(selector(id, "confirm"));
    const cancel = app.layout(selector(id, "cancel"));
    expect(confirm?.x).toBeLessThan(cancel?.x ?? Number.NEGATIVE_INFINITY);
  });
});
