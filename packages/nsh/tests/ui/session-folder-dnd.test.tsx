import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { SESSION_FOLDER_DND_OWNER, SESSION_FOLDER_DND_SCOPE, sessionFolderDndFrameId, sessionFolderDndItemId, sessionFolderDndStates } from "../../src/ui/session-folder-dnd.states";
import interactions from "../../units/session-folder-dnd/interactions.json";
import reactDark from "../../units/session-folder-dnd/react.dark.layout.json";
import reactLight from "../../units/session-folder-dnd/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";
import { expectReactBox, matchesReactColor } from "../helpers/react-box";
import { expectReferenceBoxes, referenceState } from "../helpers/react-reference";
import type { ReferenceDump } from "../helpers/react-reference";

const open = () => openUnit("session-folder-dnd");
const row = (name = "ses_a", state = "default") => `id:${sessionFolderDndItemId(state, name)}`;
const folder = (name = "folder-ui", state = "default") => `id:${sessionFolderDndItemId(state, name)}`;
const reactFill = (selector: string) =>
  reactLight.nodes.find((node: { testID: string | null }) => `id:${node.testID}` === selector)?.background;
const calls = (app: App, kind: string) =>
  (app.storage().__probe__ ?? "").split("\n").filter((call) => call.startsWith(`${kind}:`)).map((call) => call.slice(kind.length + 1));

function distance(app: App, source: string, target: string) {
  const from = app.layout(source);
  const to = app.layout(target);
  if (!from || !to) throw new Error(`missing ${source} or ${target}`);
  return { x: to.x + to.width / 2 - from.x - from.width / 2, y: to.y + to.height / 2 - from.y - from.height / 2 };
}

const drop = (sessionId = "ses_a") => JSON.stringify([
  sessionId, { folderId: "folder-ui", scopeKey: SESSION_FOLDER_DND_SCOPE, ownerKey: SESSION_FOLDER_DND_OWNER }, SESSION_FOLDER_DND_OWNER,
]);

describe("sessionFolderDnd", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`all fixture rows and folders have React's height, fill and opacity (${scheme})`, async () => {
      const app = await openUnit("session-folder-dnd", { colorScheme: scheme });
      const ids = sessionFolderDndStates.flatMap(({ id, folders, sessions }) => [
        sessionFolderDndFrameId(id),
        ...[...folders, ...sessions].map((item) => sessionFolderDndItemId(id, item.id)),
      ]);
      const reference: ReferenceDump = react;
      const nodes = reference.nodes.filter((node) => node.testID?.startsWith("session-folder-dnd-"));
      expect(nodes.map((node) => node.testID).sort()).toEqual(ids.sort());
      expectReferenceBoxes(app, { nodes });
      const fixture = app.layout("id:fixture");
      if (!fixture) throw new Error("missing fixture");
      for (const node of nodes) {
        const layout = app.layout(`id:${node.testID}`);
        if (!layout) throw new Error(`missing ${node.testID}`);
        expect({ id: node.testID, x: layout.x - fixture.x, y: layout.y - fixture.y, width: layout.width }).toEqual({
          id: node.testID, x: node.bounds.x, y: node.bounds.y, width: node.bounds.width,
        });
      }
      for (const { sessions } of sessionFolderDndStates) {
        for (const session of sessions) expect(app.texts()).toContain(session.title);
      }
      expect(app.texts().filter((text) => text === t("sessions.sidebar.folder.newFolderName"))).toHaveLength(
        sessionFolderDndStates.reduce((count, state) => count + state.folders.length, 0),
      );
    });
  }

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await open();
      for (const step of interaction.steps) {
        if ("hover" in step) await app.hover(`id:${step.hover}`);
        if ("key" in step) await app.keyboard.press(step.key === "ArrowDown" ? "down" : step.key.toLowerCase());
      }
      const { focused, role, name, disabled, target } = interaction.expect;
      if (focused) {
        expect(calls(app, "focus").at(-1)).toBe(focused);
        expect(app.accessibility(`id:${focused}`)).toMatchObject({ role, name, disabled });
        expect(app.accessibility(`id:${focused}`)?.pressed ?? null).toBeNull();
      } else {
        expect(app.accessibility(`id:${target}`)?.role ?? null).toBe(role);
        expectReactBox({ id: target, hover: app.viewStyle(`id:${target}`)?.backgroundColor ?? null }, {
          id: target, hover: referenceState(reactLight, target ?? "", "hover"),
        });
        expect(calls(app, "focus")).toEqual([]);
      }
      expect(calls(app, "drop")).toEqual([]);
    });
  }

  test("a row without a folder to go to is no button; a missing drag scope leaves it one", async () => {
    const app = await open();
    for (const [selector, title] of [[row("ses_unowned"), "Unknown project"], [row("ses_a", "empty-owners"), "Project without folders"]] as const) {
      expect(app.count(`${selector} >> text:${title}`)).toBe(1);
      expect(app.accessibility(selector)?.role ?? null).toBeNull();
    }
    expect(app.accessibility(row("ses_a", "unscoped"))).toMatchObject({ role: "button", name: "Session outside the drag scope", disabled: false });
  });

  test("the hover target and dimmed source clear on drop, which reports the complete route once", async () => {
    const app = await open();
    const idleFill = reactFill(folder());
    expect(idleFill).toBeTruthy();
    const idlePosition = app.layout(row());
    await app.dragAndHold(row(), distance(app, row(), folder()));
    expect(app.layout(row())).toEqual(idlePosition);
    expect(app.viewStyle(row())?.opacity).toBe(Math.fround(0.3));
    expect(app.accessibility(row())?.pressed).toBe("true");
    expect(matchesReactColor(app.viewStyle(folder())?.backgroundColor, idleFill)).toBe(false);
    expect(app.texts().filter((text) => text === "Session search")).toHaveLength(2);
    expect(app.count("role:button[Session search]")).toBe(1);
    expect(calls(app, "drop")).toEqual([]);
    await app.drop();
    expect(app.viewStyle(row())?.opacity).toBe(1);
    expectReactBox({ id: folder(), fill: app.viewStyle(folder())?.backgroundColor ?? null }, { id: folder(), fill: idleFill });
    expect(app.texts().filter((text) => text === "Session search")).toHaveLength(1);
    expect(calls(app, "drop")).toEqual([drop()]);
  });

  test("drag identity does not replace the session id sent to the drop handler", async () => {
    const app = await open();
    await app.drag(row("ses_b"), distance(app, row("ses_b"), folder()));
    expect(calls(app, "drop")).toEqual([drop("ses_b")]);
  });

  test("Escape clears an active drag and releasing it does not move the session", async () => {
    const app = await open();
    const idleFill = reactFill(folder());
    expect(idleFill).toBeTruthy();
    await app.dragAndHold(row(), distance(app, row(), folder()));
    await app.keyboard.press("escape");
    expect(app.viewStyle(row())?.opacity).toBe(1);
    expectReactBox({ id: folder(), fill: app.viewStyle(folder())?.backgroundColor ?? null }, { id: folder(), fill: idleFill });
    await app.drop();
    expect(calls(app, "drop")).toEqual([]);
  });

  test("no folder, scope, owner match or eligible target means no drop", async () => {
    const app = await open();
    await app.drag(row(), { x: 400 });
    for (const name of ["folder-disabled", "folder-archived", "folder-foreign"]) {
      const target = folder(name);
      await app.dragAndHold(row(), distance(app, row(), target));
      expectReactBox({ id: target, fill: app.viewStyle(target)?.backgroundColor ?? null }, { id: target, fill: reactFill(target) });
      await app.drop();
    }
    for (const [name, state] of [
      ["ses_c", "default"], ["ses_foreign", "default"], ["ses_unowned", "default"], ["ses_a", "unscoped"],
    ] as const) {
      const source = row(name, state);
      await app.dragAndHold(source, distance(app, source, folder("folder-ui", state)));
      expect(app.viewStyle(source)?.opacity).toBe(1);
      await app.drop();
    }
    const nestedSource = row("ses_a", "nested-owner");
    await app.drag(nestedSource, distance(app, nestedSource, folder("folder-ui", "nested-owner")));
    expect(calls(app, "drop")).toEqual([]);
  });

  test("the default owner context permits a drag with no folders, with no preview or drop", async () => {
    const app = await open();
    const source = row("ses_a", "no-folders");
    const { name } = app.accessibility(source) ?? {};
    expect(name).toBe("Session without folders");
    await app.dragAndHold(source, { y: 24 });
    expect(app.viewStyle(source)?.opacity).toBe(Math.fround(0.3));
    expect(app.texts().filter((text) => text === name)).toHaveLength(1);
    await app.drop();
    expect(app.viewStyle(source)?.opacity).toBe(1);
    expect(calls(app, "drop")).toEqual([]);
  });

  test("a touch drag needs a long press, while a mouse needs more than four points", async () => {
    const mouse = await open();
    await mouse.dragAndHold(row(), { y: 4 });
    expect(mouse.viewStyle(row())?.opacity).toBe(1);
    await mouse.drop();

    const touch = await openUnit("session-folder-dnd", { platform: "ios" });
    const delta = distance(touch, row(), folder());
    await touch.drag(row(), delta, { hold: 0 });
    expect(calls(touch, "drop")).toEqual([]);
    await touch.drag(row(), delta, { hold: 220 });
    expect(calls(touch, "drop")).toEqual([drop()]);
  });

  test("a second finger cannot drop the session after the first lifts outside a folder", async () => {
    const app = await openUnit("session-folder-dnd", { platform: "ios" });
    const layout = app.layout(row());
    if (!layout) throw new Error("missing session row");
    const x = layout.width / 2;
    const y = layout.height / 2;
    const delta = distance(app, row(), folder());
    await app.touch([{ id: 1, actions: [
      { type: "down", target: row() }, { type: "pause", duration: 220 }, { type: "move", position: { x, y: y + 24 } },
    ] }]);
    expect(app.viewStyle(row())?.opacity).toBe(Math.fround(0.3));
    await app.touch([
      { id: 1, actions: [{ type: "pause" }, { type: "up" }] },
      { id: 2, actions: [{ type: "down", target: row() }, { type: "pause" }, { type: "move", position: { x: x + delta.x, y: y + delta.y } }, { type: "up" }] },
    ]);
    expect(app.viewStyle(row())?.opacity).toBe(1);
    expect(calls(app, "drop")).toEqual([]);
  });
});
