import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { NEW_FOLDER_DIALOG_UNIT, newFolderDialogId, newFolderDialogState, newFolderDialogStates } from "../../src/ui/new-folder-dialog.states";
import interactions from "../../units/new-folder-dialog/interactions.json";
import reactDark from "../../units/new-folder-dialog/react.dark.layout.json";
import reactLight from "../../units/new-folder-dialog/react.light.layout.json";
import { headless, openUnit, probeCount } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";

const base = newFolderDialogState().id;
const select = (part: string, state = base) => `id:${newFolderDialogId(state, part)}`;

type ReferenceNode = {
  testID: string | null;
  bounds: { height: number };
  background: string | null;
  text?: string | null;
  states?: { hover: { background: string | null } };
};

function openState(id = base, colorScheme: "light" | "dark" = "light") {
  const { width, height } = newFolderDialogState(id);
  return openUnit(NEW_FOLDER_DIALOG_UNIT, { width, height, colorScheme }, { state: id });
}

function assertDismissed(app: App, created?: string) {
  expect(app.shows(`id:${base}`)).toBe(false);
  expect(probeCount(app, "close")).toBe(1);
  const calls = app.storage()[PROBE_KEY]?.split("\n").filter((call) => call !== "open");
  expect(calls).toEqual(created === undefined ? ["close"] : ["close", `create:${created}`]);
  if (created !== undefined) expect(probeCount(app, `create:${created}`)).toBe(1);
}

describe("NewFolderDialog", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    const allNodes: ReferenceNode[] = react.nodes;

    test(`captured states have the React height, fill and text (${scheme})`, async () => {
      expect(allNodes.some((node) => node.testID === base)).toBe(true);
      for (const { id } of newFolderDialogStates) {
        const nodes = allNodes.filter((node) => node.testID === id || node.testID?.startsWith(`${id}-`));
        if (nodes.length === 0) continue;
        const app = await openState(id, scheme);
        await app.waitFor(select("open", id));
        for (const node of nodes) {
          const selector = `id:${node.testID}`;
          expectReactBox({ id: node.testID, height: app.layout(selector)?.height, fill: app.viewStyle(selector)?.backgroundColor ?? null }, {
            id: node.testID, height: node.bounds.height, fill: node.background,
          });
        }
        expectReactTexts(app, nodes);
      }
    });

    test(`the enabled Create button takes React's hover fill (${scheme})`, async () => {
      const app = await openState(base, scheme);
      await app.type(select("input"), "Release notes");
      await app.hover(select("create"));
      const expected = allNodes.find((node) => node.testID === newFolderDialogId(base, "create"));
      expect(expected?.states?.hover).toBeDefined();
      expectReactBox({ id: select("create"), hover: app.viewStyle(select("create"))?.backgroundColor ?? null }, {
        id: select("create"), hover: expected?.states?.hover.background,
      });
    });
  }

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const app = await openState(from);
      if (from.endsWith("-closed")) expect(app.shows(`id:${from}`)).toBe(false);
      for (const step of steps) {
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
        if ("type" in step && step.type && step.text !== undefined) await app.type(`id:${step.type}`, step.text);
        if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
      }

      if (id.includes("-create-")) {
        assertDismissed(app, "Release notes");
      } else if (id.endsWith("-opened")) {
        expect(app.value(select("input", from))).toBe("r");
        expect(probeCount(app, "open")).toBe(1);
      } else if (id.endsWith("-reset")) {
        expect(app.value(select("input"))).toBe("");
        expect(app.enabled(select("create"))).toBe(false);
        expect(probeCount(app, "close")).toBe(1);
        expect(probeCount(app, "open")).toBe(1);
      } else if (id.endsWith("-whitespace")) {
        expect(app.value(select("input"))).toBe("   ");
        expect(app.enabled(select("create"))).toBe(false);
        expect(probeCount(app, "close")).toBe(0);
      } else if (id.endsWith("-ready") || id.endsWith("-hover")) {
        expect(app.value(select("input"))?.trim()).toBe("Release notes");
        expect(app.enabled(select("create"))).toBe(true);
      } else if (id.endsWith("-focus")) {
        await app.keyboard.press("enter");
        assertDismissed(app);
      } else {
        assertDismissed(app);
      }
    });
  }

  test("the dialog, its heading and each control have their accessible names", async () => {
    const app = await openState();
    expect(app.accessibility("role:dialog")).toMatchObject({ name: "New folder", description: "OpenChamber" });
    expect(app.accessibility(select("title"))?.role).toBe("header");
    const input = app.accessibility("label:Name");
    expect(input?.name).toBe("Name");
    expect(input?.role ?? "textbox").toBe("textbox");
    expect(app.value("label:Name")).toBe("");
    expect(app.accessibility(select("cancel"))).toMatchObject({ role: "button", name: "Cancel" });
    expect(app.accessibility(select("create"))).toMatchObject({ role: "button", name: "Create and move", disabled: true });
    expect(app.accessibility("label:Close")).toMatchObject({ role: "button", name: "Close" });
    expect(app.viewStyle(select("create"))?.opacity).toBe(0.5);
    await expect(app.press(select("create"))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, "close")).toBe(0);
    expect(app.shows(`id:${base}`)).toBe(true);
  });

  test("the close button and the backdrop each dismiss once without creating", async () => {
    const close = await openState();
    await close.press("label:Close");
    assertDismissed(close);

    const backdrop = await openState();
    await backdrop.press(select("backdrop"), { position: { x: 8, y: 8 } });
    assertDismissed(backdrop);
  });

  test("pasting over the name limit keeps the first 60 characters and submits those", async () => {
    const app = await openState();
    const allowed = "1234567890".repeat(6);
    await app.paste(select("input"), { text: `${allowed}extra` });
    expect(app.value(select("input"))).toBe(allowed);
    await app.keyboard.press("enter");
    assertDismissed(app, allowed);
  });

  test("typing at the limit preserves the existing characters after the caret", async () => {
    const app = await openState();
    if (headless(app)) return;
    const allowed = "1234567890".repeat(6);
    await app.paste(select("input"), { text: allowed });
    await app.keyboard.press("arrowleft");
    await app.keyboard.press("x");
    await app.keyboard.press("enter");
    assertDismissed(app, allowed);
  });

  test("omits the description when the project has no label", async () => {
    const id = "new-folder-dialog-no-project";
    const app = await openState(id);
    expect(app.shows(`id:${id}`)).toBe(true);
    expect(app.count(select("project", id))).toBe(0);
    expect(app.accessibility("role:dialog")?.description ?? "").toBe("");
  });

  test("stacks the actions in a narrow window", async () => {
    const id = "new-folder-dialog-narrow";
    const app = await openState(id);
    const create = app.layout(select("create", id));
    const cancel = app.layout(select("cancel", id));
    expect(create?.width).toBe(cancel?.width);
    expect(create?.y).toBeLessThan(cancel?.y ?? 0);
  });

  test("anchors a phone sheet to the bottom edge", async () => {
    const id = "new-folder-dialog-sheet";
    const app = await openState(id);
    const popup = app.layout(`id:${id}`);
    expect(popup?.width).toBe(390);
    expect((popup?.y ?? 0) + (popup?.height ?? 0)).toBe(844);
  });

  test("translates the accessible names and mirrors the footer in Arabic", async () => {
    const id = "new-folder-dialog-rtl";
    const app = await openState(id);
    await app.waitFor(select("create", id));
    expect(app.accessibility("role:dialog")?.name).toBe("مجلد جديد");
    expect(app.accessibility("label:الاسم")?.name).toBe("الاسم");
    expect(app.accessibility(select("create", id))?.name).toBe("إنشاء ونقل");
    expect(app.layout(select("create", id))?.x).toBeLessThan(app.layout(select("cancel", id))?.x ?? 0);
  });
});
