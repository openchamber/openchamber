import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { bulkActionBarStates } from "../../src/ui/bulk-action-bar.states";
import interactions from "../../units/bulk-action-bar/interactions.json";
import reactDark from "../../units/bulk-action-bar/react.dark.layout.json";
import reactLight from "../../units/bulk-action-bar/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";
import type { ReferenceDump } from "../helpers/react-reference";

const unit = "bulk-action-bar";
const base = `${unit}-base`;
const empty = `${unit}-empty-folders`;
const rtl = `${unit}-rtl`;
const target = (id: string) => `id:${id}`;
const fill = (app: App, id: string) => app.viewStyle(target(id))?.backgroundColor ?? null;
const hide = (app: App, id: string) => app.waitUntil(() => !app.shows(target(id)));

const buttonNames = {
  move: "Move to folder",
  restore: "Restore",
  mark: "Mark done",
  archive: "Archive",
  delete: "Delete",
  done: "Exit selection",
};

const keyboard = {
  " ": "space", Tab: "tab", Enter: "enter", Escape: "escape",
  ArrowDown: "down", ArrowUp: "up", End: "end", Home: "home",
};
const keys = new Map(Object.entries(keyboard));

const callbacks = new Map<string, string>([
  ["move-press", "move:review"], ["create-press", "create"], ["remove-press", "remove"],
  ["archive-press", "archive"], ["restore-press", "restore"], ["mark-press", "mark"],
  ["delete-press", "delete"], ["done-press", "done"], ["keyboard-select", "create"],
  ["keyboard-disabled-item", "create"], ["keyboard-button", "mark"],
]);

type Layout = { nodes: (ReferenceDump["nodes"][number] & { text?: string | null })[] };
const referenceFor = (scheme: "light" | "dark"): Layout => scheme === "light" ? reactLight : reactDark;

describe("BulkActionBar", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`every state and every tagged button have React's height, fill and dimming in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      const reference = referenceFor(scheme);
      for (const { id } of bulkActionBarStates) {
        expect(reference.nodes.some((node) => node.testID === id)).toBe(true);
        expect(app.count(target(id))).toBe(1);
      }
      expectReferenceBoxes(app, reference);
    });
  }

  test("shows React's selection counts and inline unavailable reason", async () => {
    const app = await openUnit(unit);
    const referenceTexts = referenceFor("light").nodes;
    const measured = referenceTexts.flatMap((node) => node.text ? [node.text] : []);
    expect(measured).toContain("3 selected");
    expect(measured).toContain("0 selected");
    const drawn = app.texts().join(" ");
    for (const text of measured) expect(drawn).toContain(text);
    expect(drawn).toContain("This machine isn't answering.");
  });

  test("names every button and hides actions that do not apply", async () => {
    const app = await openUnit(unit);
    for (const [part, name] of Object.entries(buttonNames)) {
      const state = part === "restore" ? `${unit}-archived` : base;
      expect(app.accessibility(target(`${state}-${part}`))).toMatchObject({ role: "button", name });
    }
    expect(app.accessibility(target(`${base}-move`))?.expanded ?? false).toBe(false);
    for (const state of ["no-selection", "no-scope", "cannot-file", "archived", "archived-empty", "unavailable", "archived-unavailable"]) {
      expect(app.shows(target(`${unit}-${state}-move`))).toBe(false);
    }
    expect(app.shows(target(`${base}-restore`))).toBe(false);
    expect(app.shows(target(`${unit}-archived-archive`))).toBe(false);
    expect(app.shows(target(`${unit}-no-scope-mark`))).toBe(false);
  });

  test("empty and unavailable selections disable their applicable actions", async () => {
    const app = await openUnit(unit);
    const disabled = [
      ["no-selection", ["archive", "delete", "mark"]],
      ["unavailable", ["archive", "delete", "mark"]],
      ["archived-empty", ["restore", "delete"]],
      ["archived-unavailable", ["restore", "delete"]],
    ] as const;
    for (const [state, parts] of disabled) {
      const id = `${unit}-${state}`;
      for (const part of parts) {
        const selector = target(`${id}-${part}`);
        expect(app.accessibility(selector)).toMatchObject({ role: "button", name: buttonNames[part], disabled: true });
        await expect(app.press(selector)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
        expect(probeCount(app, `${id}:${part}`)).toBe(0);
      }
      expect(app.enabled(target(`${id}-done`))).toBe(true);
    }
    await app.press(target(`${empty}-move`));
    const noFolders = target(`${empty}-no-folders`);
    await app.waitFor(noFolders);
    expect(app.accessibility(noFolders)).toMatchObject({ role: "menuitem", name: "No folders yet", disabled: true });
    await expect(app.press(noFolders)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(app.shows(target(`${empty}-remove`))).toBe(false);
    expect(app.accessibility(target(`${empty}-move`))?.expanded).toBe(true);
  });

  test("previews show the open and translated menus before any action", async () => {
    const filled = await openUnit(`${unit}-open`);
    const blank = await openUnit(`${unit}-open-empty`);
    const translated = await openUnit(`${unit}-open-rtl`);
    await filled.waitFor(target(`${unit}-open-folder-inbox`));
    await blank.waitFor(target(`${unit}-open-empty-no-folders`));
    await translated.waitFor("label:نقل إلى مجلد");
    expect(filled.accessibility(target(`${unit}-open-move`))?.expanded).toBe(true);
    expect(blank.accessibility(target(`${unit}-open-empty-create`))?.name).toBe("New folder...");
    expect(translated.accessibility(target(`${unit}-open-rtl-create`))?.name).toBe("مجلد جديد…");
    expect(translated.texts()).toContain("3 محددة");
  });

  for (const scenario of interactions) {
    test(scenario.id, async () => {
      const app = await openUnit(unit);
      for (const step of scenario.steps) {
        if (step.press) await app.press(target(step.press));
        if ("hover" in step && step.hover) await app.hover(target(step.hover));
        if ("key" in step && step.key) await app.keyboard.press(keys.get(step.key) ?? step.key);
        if (step.waitFor) await app.waitFor(target(step.waitFor));
      }

      const name = scenario.id.slice(`${unit}-`.length);
      const callback = callbacks.get(name);
      if (callback) {
        expect(probeCount(app, `${scenario.from}:${callback}`)).toBe(1);
        if (["move:review", "create", "remove"].includes(callback)) {
          await hide(app, `${scenario.from}-create`);
          expect(app.accessibility(target(`${scenario.from}-move`))?.expanded ?? false).toBe(false);
          for (const other of ["move:inbox", "move:review", "create", "remove"]) {
            if (callback !== other) expect(probeCount(app, `${scenario.from}:${other}`)).toBe(0);
          }
        }
        return;
      }

      if (name.endsWith("-hint")) {
        const part = Object.entries(buttonNames).find(([key]) => name === `${key}-hint`);
        if (!part) throw new Error(`Missing action name for ${name}`);
        expect(app.texts()).toContain(part[1]);
        expect(fill(app, `${scenario.from}-${part[0]}`)).not.toBeNull();
        return;
      }

      if (name === "menu-press") {
        expect(app.accessibility(target(`${base}-move`))?.expanded).toBe(true);
        for (const [id, itemName] of [["folder-inbox", "Inbox"], ["folder-review", "Review"], ["create", "New folder..."], ["remove", "Remove from folder"]]) {
          expect(app.accessibility(target(`${base}-${id}`))).toMatchObject({ role: "menuitem", name: itemName });
        }
      } else if (name === "keyboard-focus") {
        await hide(app, `${base}-move-tooltip`);
        expect(fill(app, `${base}-mark`)).not.toBeNull();
        expect(app.texts()).toContain("Mark done");
      } else if (name === "keyboard-menu") {
        expect(fill(app, `${base}-folder-review`)).not.toBeNull();
        expect(fill(app, `${base}-folder-inbox`)).toBeNull();
      } else if (name === "keyboard-dismiss") {
        await hide(app, `${base}-folder-inbox`);
        expect(app.accessibility(target(`${base}-move`))?.expanded ?? false).toBe(false);
        await app.keyboard.press("enter");
        await app.waitFor(target(`${base}-folder-inbox`));
      } else if (name === "menu-rtl") {
        expect(app.accessibility(target(`${rtl}-folder-mixed`))?.name).toBe("مراجعة OpenChamber");
        expect(app.accessibility(target(`${rtl}-folder-long`))?.name).toBe("Release coordination and deferred follow-ups");
        expect(app.shows(target(`${rtl}-remove`))).toBe(false);
      } else {
        throw new Error(`Missing assertion for ${name}`);
      }
    });
  }

  test("Ctrl+N and Ctrl+P move the menu highlight among enabled rows", async () => {
    const app = await openUnit(unit);
    await app.keyboard.press("tab");
    await app.keyboard.press("down");
    await app.waitFor(target(`${base}-folder-inbox`));
    await app.keyboard.press("ctrl+n");
    await app.waitUntil(() => fill(app, `${base}-folder-review`) !== null);
    await app.keyboard.press("ctrl+p");
    await app.waitUntil(() => fill(app, `${base}-folder-inbox`) !== null);
    await app.keyboard.press("enter");
    expect(probeCount(app, `${base}:move:inbox`)).toBe(1);
  });

  test("a touch hold shows the hint without firing the action", async () => {
    const app = await openUnit(unit, { platform: "ios", clock: {} });
    await app.longPress(target(`${base}-delete`));
    const tooltip = `${base}-delete-tooltip`;
    await app.waitFor(target(tooltip));
    expect(probeCount(app, `${base}:delete`)).toBe(0);
    await app.clock?.runFor(1800);
    expect(app.shows(target(tooltip))).toBe(false);
  });
});
