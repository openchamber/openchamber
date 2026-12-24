import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import {
  draftAttachmentNotesStates,
  draftAttachmentNotesEmptyScenarios,
  emptyDraftAttachmentNotesState,
} from "../../src/ui/draft-attachment-notes.states";
import interactions from "../../units/draft-attachment-notes/interactions.json";
import reactDark from "../../units/draft-attachment-notes/react.dark.layout.json";
import reactLight from "../../units/draft-attachment-notes/react.light.layout.json";
import { headless, openUnit } from "../helpers/open-unit";

const unit = "draft-attachment-notes";
const wide = `${unit}-base`;
const narrow = `${unit}-narrow`;
const rtl = `${unit}-rtl`;
const label = `${wide}-large-named-label`;

describe("DraftAttachmentNotes", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      await app.waitFor("id:fixture");
      for (const { id } of draftAttachmentNotesStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (id === emptyDraftAttachmentNotesState.id) {
          expect(expected).toBeUndefined();
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        if (!expected) throw new Error(`Missing React layout for ${id}`);
        expect(app.count(`id:${id}`)).toBe(1);
        const height = app.layout(`id:${id}`)?.height;
        if (headless(app) && id === narrow) {
          expect(height).toBeGreaterThan(app.layout(`id:${wide}`)!.height);
        } else {
          expectReactBox({ id, height }, { id, height: expected.bounds.height });
        }
        expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, fill: expected.background,
        });
      }
    });
  }

  test("shows every localized note and formats the size only when present", async () => {
    const app = await openUnit(unit);
    await app.waitFor("id:fixture");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
    for (const id of [wide, narrow, rtl]) {
      expect(app.accessibility(`id:${id}-large-named-size`)?.name).toBe("2.5 MB");
      expect(app.count(`id:${id}-large-unnamed-size`)).toBe(0);
      expect(app.accessibility(`id:${id}-machine-named-size`)?.name).toBe("1.5 KB");
      expect(app.accessibility(`id:${id}-machine-unnamed-size`)?.name).toBe("80 B");
    }
  });

  test("shows no panel for a draft without notes", async () => {
    const { id } = emptyDraftAttachmentNotesState;
    const app = await openUnit(id);
    await app.waitFor("id:fixture");
    expect(app.layout("id:fixture")).toMatchObject({ width: 672, height: 32 });
    expect(app.count(`id:${id}`)).toBe(0);
  });

  for (const scenario of draftAttachmentNotesEmptyScenarios) {
    test(`shows no panel with ${scenario}`, async () => {
      const app = await openUnit(unit, {}, { state: `${unit}-${scenario}` });
      await app.waitFor("id:fixture");
      // Three frames without a height, the two gaps between them and the padding.
      expect(app.layout("id:fixture")).toMatchObject({ width: 672, height: 56 });
      for (const id of [wide, narrow, rtl]) expect(app.count(`id:${id}`)).toBe(0);
    });
  }

  test("mirrors the size and decorative icon without adding a tab stop", async () => {
    const app = await openUnit(unit);
    await app.waitFor(`id:${label}`);
    const position = (id: string, part: string) => app.layout(`id:${id}-large-named-${part}`)!.x;
    expect(position(wide, "icon")).toBeLessThan(position(wide, "size"));
    expect(position(rtl, "icon")).toBeGreaterThan(position(rtl, "size"));
    expect(app.accessibility(`id:${wide}-large-named-icon`)).toBeNull();
    expect(app.accessibility(`id:${label}`)?.name).toContain("DesignReviewPresentationForTheInternationalRelease.pdf");
    const texts = app.texts();
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    expect(app.texts()).toEqual(texts);
    expect(app.accessibility(`id:${label}`)?.role).not.toBe("button");
  });

  test("hover shows the full note and moving away hides it", async () => {
    const app = await openUnit(unit, { platform: "linux", clock: {} });
    await app.waitFor(`id:${label}`);
    const text = app.accessibility(`id:${label}`)?.name;
    expect(text).toBeTruthy();
    const occurrences = () => app.texts().filter((value) => value === text).length;
    const initial = occurrences();
    const [enter, leave] = interactions[0].steps;
    await app.hover(`id:${enter.hover}`);
    await app.waitUntil(() => occurrences() === initial + 1);
    await app.hover(`id:${leave.hover}`);
    await app.waitUntil(() => occurrences() === initial);
  });
});
