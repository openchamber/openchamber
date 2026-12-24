import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactTexts } from "../helpers/react-text";

import { referenceCommentsSectionStates } from "../../src/ui/reference-comments-section.states";
import reactDark from "../../units/reference-comments-section/react.dark.layout.json";
import reactLight from "../../units/reference-comments-section/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactHeightAroundLines } from "../helpers/wrapped-text";

const states = [...referenceCommentsSectionStates];
const UNIT = "reference-comments-section";
const ACTIVITY = "reference-comments-section-activity";
const FALLBACK = "reference-comments-section-fallback";

describe("ReferenceCommentsSection", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws it, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
      let compared = 0;
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        expect({ id, inReact: expected !== undefined }).toEqual({ id, inReact: true });
        if (!expected) continue;
        compared += 1;
        // Only the narrow column wraps a comment's body, 23 a line.
        expectReactHeightAroundLines(app, react.nodes, id, { lines: id === `${UNIT}-narrow` ? [23] : [] });
        expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: expected.background });
      }
      expect(compared).toBe(states.length);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(UNIT);
    expectReactTexts(app, reactLight.nodes);
  });

  test("each render branch draws its own line", async () => {
    const app = await openUnit(UNIT);
    expect(app.count("id:reference-comments-section-loading-pending")).toBe(1);
    expect(app.count("id:reference-comments-section-idle-pending")).toBe(1);
    expect(app.count("id:reference-comments-section-error-error")).toBe(1);
    expect(app.count("id:reference-comments-section-empty-empty")).toBe(1);
    const texts = app.texts();
    expect(texts).toContain("Couldn’t load the list: GitHub answered 502");
    expect(texts).toContain("No comments yet.");
    expect(texts).toContain("Latest 2 of 14");
    expect(texts).toContain("Activity");
    expect(texts).toContain("Comments");
  });

  test("the filter shows only for a ready, non-empty activity list with threads", async () => {
    const app = await openUnit(UNIT);
    expect(app.count(`id:${ACTIVITY}-filter`)).toBe(1);
    expect(app.count("id:reference-comments-section-comments-filter")).toBe(0);
    expect(app.count("id:reference-comments-section-idle-filter")).toBe(0);
    expect(app.count("id:reference-comments-section-threads-unavailable-filter")).toBe(0);
    const trigger = app.accessibility(`id:${ACTIVITY}-filter`);
    expect(trigger?.role).toBe("button");
    expect(trigger?.label).toBe("Filter activity: All activity");
  });

  test("a thread filter narrows the list and names its count in the trigger", async () => {
    const app = await openUnit(UNIT);
    expect(app.count(`id:${ACTIVITY} >> text:Add the login form`)).toBe(1);
    await app.press(`id:${ACTIVITY}-filter`);
    expect(app.accessibility(`id:${ACTIVITY}-filter-all`)?.checked).toBe("true");
    await app.press(`id:${ACTIVITY}-filter-resolved`);
    expect(app.accessibility(`id:${ACTIVITY}-filter`)?.label).toBe("Filter activity: Resolved · 1");
    expect(app.count(`id:${ACTIVITY} >> text:Add the login form`)).toBe(0);
  });

  test("a thread filter picked before falls back to everything that arrived when the thread read is lost", async () => {
    const app = await openUnit(UNIT);
    await app.press(`id:${FALLBACK}-filter`);
    await app.press(`id:${FALLBACK}-filter-resolved`);
    expect(app.accessibility(`id:${FALLBACK}-filter`)?.label).toBe("Filter activity: Resolved · 1");
    await app.press(`id:${FALLBACK}-toggle-threads`);
    expect(app.count(`id:${FALLBACK}-filter`)).toBe(0);
    expect(app.count(`id:${FALLBACK}-threads-unavailable`)).toBe(1);
    expect(app.count(`id:${FALLBACK}-empty-filter`)).toBe(0);
    expect(app.texts()).toContain("Add the login form");
  });

  test("a lost thread read with nothing else is not an empty conversation", async () => {
    const app = await openUnit(UNIT);
    expect(app.count("id:reference-comments-section-threads-unavailable-empty-threads-unavailable")).toBe(1);
    expect(app.count("id:reference-comments-section-threads-unavailable-empty-empty")).toBe(0);
  });

  test("a filter with no match says so", async () => {
    const app = await openUnit(UNIT);
    await app.press("id:reference-comments-section-rtl-filter");
    await app.press("id:reference-comments-section-rtl-filter-unresolved");
    expect(app.count("id:reference-comments-section-rtl-empty-filter")).toBe(1);
    expect(app.texts()).toContain("No unresolved comments.");
  });

  test("the menu opens from the keyboard and Escape closes it, leaving the filter", async () => {
    const app = await openUnit(UNIT);
    await app.press(`id:${ACTIVITY}-filter`);
    expect(app.count(`id:${ACTIVITY}-filter-resolved`)).toBe(1);
    await app.keyboard.press("escape");
    await app.waitFor(`id:${ACTIVITY}-filter-resolved`, { state: "gone" });
    expect(app.accessibility(`id:${ACTIVITY}-filter`)?.label).toBe("Filter activity: All activity");
  });

  test("attach all hands over every visible comment once, with their keys", async () => {
    const app = await openUnit(UNIT);
    expect(app.count("id:reference-comments-section-comments-attach-all")).toBe(0);
    await app.press("id:reference-comments-section-attachments-attach-all");
    expect(probeCount(app, "reference-comments-section-attachments:attachAll:c1,t2")).toBe(1);
  });
});
