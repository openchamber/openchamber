import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { sessionDraftRowStates } from "../../src/ui/session-draft-row.states";
import reactDark from "../../units/session-draft-row/react.dark.layout.json";
import reactLight from "../../units/session-draft-row/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...sessionDraftRowStates];

describe("SessionDraftRow", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("session-draft-row", { colorScheme: scheme });
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("session-draft-row");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("labels a draft by its first non-empty line, else by its attachment count", async () => {
    const app = await openUnit("session-draft-row");
    const texts = app.texts();
    expect(texts).toContain("Fix the flaky reconnect test");
    expect(texts).toContain("Draft with 1 attachment");
    expect(texts).toContain("Draft with 3 attachments");
  });

  test("the open control is a button named after the draft and opens it once", async () => {
    const app = await openUnit("session-draft-row");
    const control = app.accessibility("id:session-draft-row-base-open");
    expect(control?.role).toBe("button");
    expect(control?.name).toBe("Open draft: Fix the flaky reconnect test");
    await app.press("id:session-draft-row-base-open");
    expect(probeCount(app, "session-draft-row-base:open")).toBe(1);
    expect(probeCount(app, "session-draft-row-base:discard")).toBe(0);
  });

  test("discard runs once and does not open the draft", async () => {
    const app = await openUnit("session-draft-row");
    const discard = app.accessibility("id:session-draft-row-actions-discard");
    expect(discard?.role).toBe("button");
    expect(discard?.name).toBe("Discard draft");
    await app.press("id:session-draft-row-actions-discard");
    expect(probeCount(app, "session-draft-row-actions:discard")).toBe(1);
    expect(probeCount(app, "session-draft-row-actions:open")).toBe(0);
  });

  test("the discard button shows only while the row is hovered, unless actions always show", async () => {
    const app = await openUnit("session-draft-row");
    expect(app.viewStyle("id:session-draft-row-base-discard")?.effectiveOpacity).toBe(0);
    expect(app.viewStyle("id:session-draft-row-actions-discard")?.effectiveOpacity).toBe(1);
    await app.hover("id:session-draft-row-base");
    expect(app.viewStyle("id:session-draft-row-base-discard")?.effectiveOpacity).toBe(1);
  });

  test("a detailed row shows its branch, and the project only in a mixed list", async () => {
    const app = await openUnit("session-draft-row");
    const texts = app.texts();
    expect(texts).toContain("feature/sidebar-drafts");
    expect(texts).toContain("website");
  });

  test("a detailed row with nothing to add stays compact", async () => {
    const app = await openUnit("session-draft-row");
    expect(app.layout("id:session-draft-row-detailed-plain")?.height).toBe(app.layout("id:session-draft-row-base")?.height);
  });
  test("on the phone opening a draft also closes the session switcher, once", async () => {
    const app = await openUnit("session-draft-row");
    await app.press("id:session-draft-row-mobile-open");
    expect(probeCount(app, "session-draft-row-mobile:open")).toBe(1);
    expect(probeCount(app, "session-draft-row-mobile:setSessionSwitcherOpen:false")).toBe(1);
    await app.press("id:session-draft-row-base-open");
    expect(probeCount(app, "session-draft-row-base:setSessionSwitcherOpen:false")).toBe(0);
  });

  test("a press on the row box opens the draft", async () => {
    const app = await openUnit("session-draft-row");
    await app.press("id:session-draft-row-nested");
    expect(probeCount(app, "session-draft-row-nested:open")).toBe(1);
  });

  test("Tab reaches the open control first, then its discard button; Return opens, Space discards", async () => {
    const app = await openUnit("session-draft-row");
    await app.keyboard.press("tab");
    await app.keyboard.press("return");
    expect(probeCount(app, "session-draft-row-base:open")).toBe(1);
    await app.keyboard.press("tab");
    await app.keyboard.press("space");
    expect(probeCount(app, "session-draft-row-base:discard")).toBe(1);
    expect(probeCount(app, "session-draft-row-base:open")).toBe(1);
  });

  test("the attachment mark shows only next to text, and the label carries the draft's first line", async () => {
    const app = await openUnit("session-draft-row");
    expect(app.accessibility("id:session-draft-row-text-and-attachment-open")?.name).toBe("Open draft: Look at this screenshot");
    expect(app.accessibility("id:session-draft-row-attachments-only-open")?.name).toBe("Open draft: Draft with 3 attachments");
  });
});
