import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { MOVE_SOURCE, MOVE_TARGET } from "../../src/ui/move-session-dialog.states";
import reactDark from "../../units/move-session-dialog/react.dark.layout.json";
import reactLight from "../../units/move-session-dialog/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "move-session-dialog";

describe("MoveSessionDialog", () => {
  for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the dialog and project rows match React in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const id of ["move", "move-title", "move-description", "move-project-source", "move-project-destination", "move-choose"]) {
        const react = reference.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!react) throw new Error(`Missing React node ${id}`);
        const native = app.layout(`id:${id}`);
        if (!native) throw new Error(`Missing native node ${id}`);
        expectReactBox({ id: react?.testID, height: native.height }, { id: react?.testID, height: react.bounds.height });
        expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: react.background });
      }
      expect(app.texts()).toContain("Move session");
      expect(app.texts()).toContain("The session continues in the chosen folder. Files stay where they are.");
      expect(app.texts()).toContain("~/projects/destination");
    });
  }

  test("marks the normalized source directory and prevents moving it to itself", async () => {
    const app = await openUnit(unit);
    const source = "id:move-project-source";
    expect(app.shows("id:move-current")).toBe(true);
    expect(app.accessibility(source)).toMatchObject({ role: "button", name: "source ~/projects/source", disabled: true });
    await expect(app.press(source)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `move:root:${MOVE_SOURCE}/:${MOVE_SOURCE}`)).toBe(0);
    expect(app.shows("id:move")).toBe(true);
  });

  test("in a low window the list scrolls down to Choose folder", async () => {
    const app = await openUnit(unit);
    await app.setViewport(1280, 140);
    const bottom = (id: string) => { const box = app.layout(`id:${id}`); return box ? box.y + box.height : null; };
    const end = bottom("move-projects") ?? 0;
    expect(app.layout("id:move-projects")?.height).toBe(70);
    expect(bottom("move-choose")).toBeGreaterThan(end);
    await app.scroll("id:move-list", 400);
    expect(bottom("move-choose")).toBeLessThanOrEqual(end);
  });

  test("selecting a project closes and moves the highest ancestor in the source directory", async () => {
    const app = await openUnit(unit);
    const destination = "id:move-project-destination";
    expect(app.accessibility(destination)).toMatchObject({ role: "button", name: "Destination ~/projects/destination", disabled: false });
    await app.press(destination);
    expect(probeCount(app, `move:root:${MOVE_SOURCE}/:${MOVE_TARGET}`)).toBe(1);
    expect(probeCount(app, `move:child:${MOVE_SOURCE}/:${MOVE_TARGET}`)).toBe(0);
    expect(probeCount(app, `move:external:${MOVE_SOURCE}/:${MOVE_TARGET}`)).toBe(0);
    expect(probeCount(app, "closed")).toBe(1);
    expect(app.shows("id:move")).toBe(false);
  });

  test("missing sessions close without asking the host to move another session", async () => {
    const app = await openUnit(unit, {}, { missing: "true" });
    await app.press("id:move-project-destination");
    expect(probeCount(app, `move:root:${MOVE_SOURCE}/:${MOVE_TARGET}`)).toBe(0);
    expect(probeCount(app, "closed")).toBe(1);
  });

  test("the folder chooser temporarily replaces the project list", async () => {
    const app = await openUnit(unit);
    expect(app.accessibility("id:move-choose")).toMatchObject({ role: "button", name: "Choose folder…", disabled: false });
    await app.press("id:move-choose");
    expect(app.shows("id:move-project-destination")).toBe(false);
    expect(app.texts()).toContain("Add project");
    await app.keyboard.press("escape");
    expect(app.shows("id:move-project-destination")).toBe(true);
    expect(probeCount(app, "closed")).toBe(0);
  });

  test("with no projects, only runtimes with a folder chooser offer another destination", async () => {
    const empty = await openUnit("move-session-dialog-empty");
    expect(empty.shows("id:empty-choose")).toBe(true);
    expect(empty.shows("id:empty-project-source")).toBe(false);
    const vscode = await openUnit("move-session-dialog-vscode");
    expect(vscode.shows("id:vscode-project-destination")).toBe(true);
    expect(vscode.shows("id:vscode-choose")).toBe(false);
    const vscodeEmpty = await openUnit("move-session-dialog-vscode-empty");
    expect(vscodeEmpty.shows("id:vscode-empty")).toBe(true);
    expect(vscodeEmpty.shows("id:vscode-empty-choose")).toBe(false);
  });

  test("Escape dismisses without moving and a closed dialog has no focusable rows", async () => {
    const app = await openUnit(unit);
    await app.keyboard.press("escape");
    expect(app.shows("id:move-project-destination")).toBe(false);
    expect(probeCount(app, `move:root:${MOVE_SOURCE}/:${MOVE_TARGET}`)).toBe(0);
    expect(probeCount(app, "closed")).toBe(1);
    const closed = await openUnit("move-session-dialog-closed");
    expect(closed.shows("id:closed-project-destination")).toBe(false);
  });

  test("the translated dialog fits a narrow window with long Arabic and path text", async () => {
    const app = await openUnit("move-session-dialog-narrow-rtl", { width: 360, height: 640 });
    const dialog = app.layout("id:narrow-rtl");
    if (!dialog) throw new Error("Missing narrow dialog");
    expect(dialog.width).toBeLessThanOrEqual(360);
    expect(app.shows("id:narrow-rtl-project-long")).toBe(true);
    await app.waitUntil(() => !app.texts().includes("Move session"));
    expect(app.shows("id:narrow-rtl-choose")).toBe(true);
  });
});
