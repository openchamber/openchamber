import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { confirmDialogsStates } from "../../src/ui/confirm-dialogs.states";
import interactions from "../../units/confirm-dialogs/interactions.json";
import reactDark from "../../units/confirm-dialogs/react.dark.layout.json";
import reactLight from "../../units/confirm-dialogs/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const id = (value: string) => `id:${value}`;

const descriptions = new Map(Object.entries({
  "confirm-dialogs": '"Review notes" will be archived.',
  "confirm-dialogs-session-archive-one": '"Review notes" and its 1 sub-task will be archived.',
  "confirm-dialogs-session-archive-many": '"Review notes" and its 3 sub-tasks will be archived.',
  "confirm-dialogs-session-delete": '"Untitled Session" will be permanently deleted.',
  "confirm-dialogs-session-delete-one": '"Review notes" and its 1 sub-task will be permanently deleted.',
  "confirm-dialogs-session-delete-many": '"Review notes" and its 3 sub-tasks will be permanently deleted.',
  "confirm-dialogs-bulk-archive-one": "1 session will be archived.",
  "confirm-dialogs-bulk-archive-many": "3 sessions will be archived.",
  "confirm-dialogs-bulk-delete-one": "1 session will be permanently deleted.",
  "confirm-dialogs-bulk-delete-many": "3 sessions will be permanently deleted.",
  "confirm-dialogs-bulk-zero": "0 sessions will be archived.",
  "confirm-dialogs-folder-empty": '"Drafts" will be permanently deleted.',
  "confirm-dialogs-folder-sessions": '"Drafts" will be deleted. Sessions inside will not be deleted.',
  "confirm-dialogs-folder-one-subfolder": '"Drafts" will be deleted along with 1 sub-folder. Sessions inside will not be deleted.',
  "confirm-dialogs-folder-many-subfolders": '"Drafts" will be deleted along with 3 sub-folders. Sessions inside will not be deleted.',
  "confirm-dialogs-narrow": '"Review notes for the accessibility audit of the sidebar navigation and all project settings" and its 3 sub-tasks will be permanently deleted.',
  "confirm-dialogs-sheet": '"Review notes" and its 1 sub-task will be archived.',
  "confirm-dialogs-rtl": 'ستتم أرشفة "\u2068Review notes for the accessibility audit of the sidebar navigation and all project settings\u2069" و3 مهام فرعية تابعة لها.',
}));

function stateFor(unit: string) {
  const state = confirmDialogsStates.find((entry) => entry.id === unit);
  if (!state) throw new Error(`Unknown confirmation frame: ${unit}`);
  return state;
}

function renders(app: App, testID: string) {
  return app.count(id(testID)) > 0 && app.shows(id(testID));
}

async function play(app: App, steps: (typeof interactions)[number]["steps"]) {
  for (const step of steps) {
    if ("press" in step && step.press) await app.press(id(step.press));
    else if ("hover" in step) await app.hover(id(step.hover));
    else if ("waitFor" in step && step.waitFor) await app.waitFor(id(step.waitFor));
    else if ("key" in step && step.key) await app.keyboard.press(step.key === "Enter" ? "return" : step.key.toLowerCase());
  }
}

describe("Sidebar confirmation dialogs", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the default dialog has React's height, fills and text in ${scheme}`, async () => {
      const unit = "confirm-dialogs";
      const app = await openUnit(unit, { colorScheme: scheme, width: react.root.width, height: react.root.height });
      const nodes: { testID: string | null; bounds: { height: number }; background: string | null; text: string | null }[] = react.nodes;
      const texts = app.texts();
      for (const testID of [unit, ...["backdrop", "header", "title", "description", "footer", "never-ask", "actions", "cancel", "confirm", "open"].map((part) => `${unit}-${part}`)]) {
        const expected = nodes.find((node) => node.testID === testID);
        if (!expected) throw new Error(`React capture lacks ${testID}`);
        expectReactBox({ id: testID, height: app.layout(id(testID))?.height, fill: app.viewStyle(id(testID))?.backgroundColor ?? null }, {
          id: testID, height: expected.bounds.height, fill: expected.background,
        });
        if (expected.text) expect(texts).toContain(expected.text);
      }
    });
  }

  for (const state of confirmDialogsStates) {
    test(`${state.id} draws the right warning and exposes its controls`, async () => {
      const unit = state.id;
      const app = await openUnit(unit, state.viewport);
      if (state.initiallyOpen === false) {
        expect(renders(app, unit)).toBe(false);
        expect(app.accessibility(id(`${unit}-open`))).toMatchObject({ role: "button", name: "Delete session" });
        await expect(app.press(id(`${unit}-confirm`))).rejects.toMatchObject({ code: "ERR_NSH_TEST_NOT_FOUND" });
        expect(probeCount(app, `${unit}:confirm`)).toBe(0);
        return;
      }
      await app.waitFor(id(`${unit}-confirm`));
      const archived = state.kind === "folder" || state.request.archivedBucket;
      const plural = state.kind === "bulk" && state.request.sessionCount !== 1;
      const action = state.locale ? "أرشفة" : archived ? "Delete" : "Archive";
      const title = state.locale ? "أرشفة الجلسة؟"
        : `${action} ${state.kind === "folder" ? "folder" : plural ? "sessions" : "session"}?`;
      const description = descriptions.get(unit);
      if (!description) throw new Error(`No expected warning for ${unit}`);
      expect(app.accessibility("role:dialog")).toMatchObject({ name: title, description });
      expect(app.accessibility(id(`${unit}-title`))?.role).toBe("header");
      expect(app.accessibility(id(`${unit}-cancel`))).toMatchObject({ role: "button", name: state.locale ? "إلغاء" : "Cancel" });
      expect(app.accessibility(id(`${unit}-confirm`))).toMatchObject({ role: "button", name: action });
      expect(app.count("label:Close")).toBe(0);
      expect(app.enabled(id(`${unit}-cancel`))).toBe(true);
      expect(app.enabled(id(`${unit}-confirm`))).toBe(true);
      if (state.kind === "folder") expect(app.count(id(`${unit}-never-ask`))).toBe(0);
      else {
        expect(app.accessibility(id(`${unit}-never-ask`))).toMatchObject({
          role: "button",
          name: state.locale ? "عدم السؤال مجددًا" : "Never ask",
          pressed: String(state.showDeletionDialog === false),
        });
        expect(app.enabled(id(`${unit}-never-ask`))).toBe(true);
      }
      expect(app.layout(id(`${unit}-confirm`))?.height).toBe(32);
      expect(app.layout(id(`${unit}-cancel`))?.height).toBe(32);
    });
  }

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const unit = interaction.from;
      const app = await openUnit(unit, stateFor(unit).viewport);
      const styles = () => ({
        cancel: app.viewStyle(id(`${unit}-cancel`))?.backgroundColor,
        confirm: app.viewStyle(id(`${unit}-confirm`))?.backgroundColor,
        toggle: app.spanStyle(`${id(`${unit}-never-ask`)} >> text:${stateFor(unit).locale ? "عدم السؤال مجددًا" : "Never ask"}`).color,
      });
      const resting = interaction.id.endsWith("-hover") ? styles() : null;
      await play(app, interaction.steps);
      const reopened = interaction.id === "session-return-focus-and-reopen";
      const opens = reopened ? 2 : interaction.id === "session-open-by-press" ? 1 : 0;
      const confirmed = interaction.id.includes("-confirm-by-") || interaction.id === "session-confirm-keeps-controlled-dialog-open";
      const dismissed = interaction.id.includes("-cancel-by-") || interaction.id === "sheet-dismiss-by-backdrop";
      expect(probeCount(app, `${unit}:open`)).toBe(opens);
      expect(probeCount(app, `${unit}:confirm`)).toBe(confirmed ? 1 : 0);
      expect(probeCount(app, `${unit}:value:null`)).toBe(dismissed || reopened ? 1 : 0);
      expect(probeCount(app, `${unit}:value:request`)).toBe(0);
      const checked = interaction.id.startsWith("session-checked-");
      const unchecked = interaction.id.includes("-unchecked-");
      expect(probeCount(app, `${unit}:preference:false`)).toBe(checked ? 1 : 0);
      expect(probeCount(app, `${unit}:preference:true`)).toBe(unchecked ? 1 : 0);
      if (checked || unchecked) {
        expect(app.accessibility(id(`${unit}-never-ask`))?.pressed).toBe(String(checked));
      }
      if (dismissed || (confirmed && !stateFor(unit).keepOpenOnConfirm)) {
        await app.waitUntil(() => !renders(app, unit));
      } else {
        expect(renders(app, unit)).toBe(true);
      }
      if (resting) {
        const hovered = styles();
        if (interaction.id.includes("-toggle-")) expect(hovered.toggle).not.toBe(resting.toggle);
        if (interaction.id.includes("-cancel-")) expect(hovered.cancel).not.toBe(resting.cancel);
        if (interaction.id.includes("-confirm-")) expect(hovered.confirm).not.toBe(resting.confirm);
      }
      if (interaction.id === "session-confirm-focus") {
        await app.keyboard.press("return");
        expect(probeCount(app, `${unit}:confirm`)).toBe(1);
      }
    });
  }

  test("Escape and backdrop clicks dismiss through the same setter, without confirming", async () => {
    const unit = "confirm-dialogs-folder-many-subfolders";
    const app = await openUnit(unit);
    await app.press(id(`${unit}-backdrop`), { position: { x: 8, y: 8 } });
    await app.waitUntil(() => !renders(app, unit));
    expect(probeCount(app, `${unit}:value:null`)).toBe(1);
    expect(probeCount(app, `${unit}:confirm`)).toBe(0);
    await app.press(id(`${unit}-open`));
    await app.keyboard.press("escape");
    await app.waitUntil(() => !renders(app, unit));
    expect(probeCount(app, `${unit}:value:null`)).toBe(2);
    expect(probeCount(app, `${unit}:confirm`)).toBe(0);
  });

  test("the narrow footer stacks, the sheet sits at the bottom, and Arabic mirrors the actions", async () => {
    const narrow = await openUnit("confirm-dialogs-narrow", stateFor("confirm-dialogs-narrow").viewport);
    expect(narrow.layout("id:confirm-dialogs-narrow")?.width).toBe(358);
    expect(narrow.layout("id:confirm-dialogs-narrow-cancel")?.y ?? 0)
      .toBeLessThan(narrow.layout("id:confirm-dialogs-narrow-never-ask")?.y ?? 0);
    const sheet = await openUnit("confirm-dialogs-sheet", stateFor("confirm-dialogs-sheet").viewport);
    const popup = sheet.layout("id:confirm-dialogs-sheet");
    expect(popup?.width).toBe(390);
    expect((popup?.y ?? 0) + (popup?.height ?? 0)).toBe(640);
    const rtl = await openUnit("confirm-dialogs-rtl");
    await rtl.waitFor("id:confirm-dialogs-rtl-confirm");
    expect(rtl.layout("id:confirm-dialogs-rtl-confirm")?.x ?? 0)
      .toBeLessThan(rtl.layout("id:confirm-dialogs-rtl-cancel")?.x ?? 0);
  });

  test("a short window can scroll a long warning to its cancel button", async () => {
    const unit = "confirm-dialogs-narrow";
    const app = await openUnit(unit, { width: 390, height: 160 });
    const cancel = id(`${unit}-cancel`);
    expect(app.layout(cancel)?.clipped).toBe(true);
    await app.scroll(id(unit), 400);
    await app.waitUntil(() => app.layout(cancel)?.clipped === false);
    await app.press(cancel);
    expect(probeCount(app, `${unit}:value:null`)).toBe(1);
    expect(probeCount(app, `${unit}:confirm`)).toBe(0);
  });
});
