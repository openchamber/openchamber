import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { NOTE_BODY, NOTES_UNIT, PROJECT } from "../../src/ui/notes-section.states";
import reactDark from "../../units/notes-section/react.dark.layout.json";
import reactLight from "../../units/notes-section/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";

const id = (part: string) => `id:${NOTES_UNIT}-${part}`;
const editor = id("detail-body-editor");
const field = id("composer-field");
const add = id("composer-add");

const caretToEnd = async (app: App) => {
  await app.type(editor, "");
  await app.keyboard.press("cmd+down");
};

/** How many saves carried exactly this body. A body has line breaks, so `probeCount`, which reads one line, cannot see it. */
const saveCount = (app: App, body: string) =>
  `${app.storage()["__probe__"] ?? ""}\nend:`.split(`save:${PROJECT.id}:release:${body}\n`).length - 1;

describe("NotesSection", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`cards match React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(NOTES_UNIT, { colorScheme: scheme });
      for (const part of ["release", "review", "manual"]) {
        const reference = react.nodes.find((node: { testID: string | null }) => node.testID === `${NOTES_UNIT}-${part}`);
        expect(reference).toBeDefined();
        expectReactBox({ id: reference?.testID, height: app.layout(id(part))?.height, fill: app.viewStyle(id(part))?.backgroundColor ?? null }, { id: reference?.testID, height: reference?.bounds.height, fill: reference?.background });
      }
      const texts = app.texts();
      const items = NOTE_BODY.split("\n- ").slice(1);
      const drawn = items.filter((line) => texts.includes(line));
      const cutOff = items.slice(drawn.length);
      expect(drawn).toEqual(items.slice(0, drawn.length));
      expect(drawn.length).toBeGreaterThan(0);
      const last = app.layout(`text:${drawn.at(-1)}`)!;
      // The host lists no text the preview cuts off whole. Rows and the footer are 4 px apart, so the next row has no room.
      if (cutOff.length > 0) expect(last.y + last.height + 4).toBeGreaterThanOrEqual(app.layout(id("release-source"))!.y - 4);
      expectReactTexts(app, react.nodes.map((node) => ({ ...node, text: node.text && cutOff.reduce((text, line) => text.replace(`${line}\n`, ""), node.text) })));
    });
  }

  test("the list has no empty warning unless a filter matched nothing", async () => {
    const filtered = await openUnit(`${NOTES_UNIT}-filtered`);
    expect(filtered.count(id("review"))).toBe(1);
    expect(filtered.count(id("release"))).toBe(0);
    const noResults = await openUnit(`${NOTES_UNIT}-no-results`);
    expect(noResults.texts()).toContain('Nothing matches "missing preview".');
    const empty = await openUnit(`${NOTES_UNIT}-empty`);
    expect(empty.count(field)).toBe(1);
    expect(empty.count(id("review"))).toBe(0);
  });

  test("a disabled composer cannot add a note", async () => {
    const app = await openUnit(`${NOTES_UNIT}-disabled`);
    expect(app.accessibility(field)?.disabled).toBe(true);
    expect(app.accessibility(add)?.disabled).toBe(true);
  });

  test("adding trims the submitted text, shows the new note and clears the composer", async () => {
    const app = await openUnit(NOTES_UNIT);
    await app.type(field, "  Write release announcement  ");
    expect(app.accessibility(add)).toMatchObject({ role: "button", label: "Add note" });
    await app.press(add);
    expect(probeCount(app, `create:${PROJECT.id}:Write release announcement`)).toBe(1);
    expect(app.value(field)).toBe("");
    expect(app.texts()).toContain("Write release announcement");
  });

  test("a failed create restores the draft and shows the store error", async () => {
    const app = await openUnit(`${NOTES_UNIT}-add-failure`);
    await app.type(field, "Retry this draft");
    await app.press(add);
    await app.waitUntil(() => app.texts().includes("Project fixture write failed"));
    expect(app.value(field)).toBe("Retry this draft");
    expect(app.count(id("added-1"))).toBe(0);
  });

  test("opening a note switches to the editor; back returns to the list", async () => {
    const app = await openUnit(NOTES_UNIT);
    expect(app.accessibility(id("release"))).toMatchObject({ role: "button", label: "Release notes" });
    await app.press(id("release"));
    expect(probeCount(app, "open:release")).toBe(1);
    expect(app.accessibility("label:Note text")).not.toBe(null);
    const back = id("detail-back");
    expect(app.accessibility(back)).toMatchObject({ role: "button", label: "Back to notes" });
    await app.press(back);
    expect(probeCount(app, "open:null")).toBe(1);
    expect(app.count(id("release"))).toBe(1);
  });

  test("the open note reads as formatted Markdown, its markers hidden until the line is edited", async () => {
    const app = await openUnit(`${NOTES_UNIT}-detail`);
    const shown = () => app.texts().join("\n");
    expect(shown()).toContain("Release notes");
    expect(shown()).not.toContain("# Release notes");
    expect(shown()).not.toContain("- Verify the package");
    await caretToEnd(app);
    await app.type(editor, "\n**Bold** line");
    expect(shown()).toContain("**Bold** line");
    expect(shown()).not.toContain("# Release notes");
  });

  test("Escape returns from the editor with the exact draft flushed", async () => {
    const app = await openUnit(`${NOTES_UNIT}-detail`);
    await caretToEnd(app);
    await app.type(editor, "\nExtra detail");
    await app.keyboard.press("escape");
    expect(app.count(id("release"))).toBe(1);
    expect(saveCount(app, `${NOTE_BODY}\nExtra detail`)).toBe(1);
  });

  test("a failed autosave preserves the draft for its blur retry", async () => {
    const app = await openUnit(`${NOTES_UNIT}-save-failure`);
    const attempt = `${NOTE_BODY}\nRetry this edit`;
    await caretToEnd(app);
    await app.type(editor, "\nRetry this edit");
    await app.waitUntil(() => saveCount(app, attempt) === 1 && app.texts().includes("Project fixture write failed"));
    await app.press(id("detail-back"));
    expect(saveCount(app, attempt)).toBe(2);
  });

  test("split keeps the selected row alongside the editor and shows a hint when nothing is open", async () => {
    const app = await openUnit(`${NOTES_UNIT}-split`);
    expect(app.count(editor)).toBe(1);
    expect(app.accessibility(id("release"))?.selected).toBe(true);
    expect(app.count(id("detail-back"))).toBe(0);
    const empty = await openUnit(`${NOTES_UNIT}-split-empty-detail`);
    expect(empty.texts()).toContain("Select a note to read or edit it.");
  });

  test("a missing note closes without dropping any other note", async () => {
    const app = await openUnit(`${NOTES_UNIT}-vanished`);
    await app.waitUntil(() => probeCount(app, "open:null") === 1);
    expect(app.count(id("release"))).toBe(1);
    expect(app.count(editor)).toBe(0);
  });

  test("the source button forwards both the session and the message without opening the note", async () => {
    const app = await openUnit(NOTES_UNIT);
    const source = id("release-source");
    expect(app.accessibility(source)).toMatchObject({ role: "button", label: "Open the message this note came from" });
    await app.press(source);
    expect(probeCount(app, "source:ses_fixture:msg_fixture")).toBe(1);
    expect(app.count(editor)).toBe(0);
  });

  test("the open note can be detached from context without closing", async () => {
    const app = await openUnit(`${NOTES_UNIT}-detail`);
    const pin = id("detail-pin");
    expect(app.accessibility(pin)).toMatchObject({ role: "button", label: "Remove from this session's context", pressed: "true" });
    await app.press(pin);
    expect(probeCount(app, "pin:release:false")).toBe(1);
    expect(app.accessibility(pin)).toMatchObject({ role: "button", label: "Add to this session's context", pressed: "false" });
    expect(app.count(editor)).toBe(1);
  });

  test("deleting hides the note immediately and Undo restores it before any write", async () => {
    const app = await openUnit(`${NOTES_UNIT}-detail`);
    await app.press(id("detail-menu"));
    await app.press(id("detail-menu-item-delete"));
    expect(app.count(id("release"))).toBe(0);
    expect(probeCount(app, `delete:${PROJECT.id}:release`)).toBe(0);
    await app.press("label:Undo");
    expect(app.count(id("release"))).toBe(1);
    expect(probeCount(app, `delete:${PROJECT.id}:release`)).toBe(0);
  });
});
