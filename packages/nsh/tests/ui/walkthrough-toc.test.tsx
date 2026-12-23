import { expectReactBox, matchesReactColor } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { walkthroughTocStates } from "../../src/ui/walkthrough-toc.states";
import reactDark from "../../units/walkthrough-toc/react.dark.layout.json";
import reactLight from "../../units/walkthrough-toc/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const RAIL = "walkthrough-toc-rail";

describe("WalkthroughToc", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("walkthrough-toc", { colorScheme: scheme });
      const ids = walkthroughTocStates.flatMap(({ id, view }) => [
        id,
        ...view.chapters.map(({ chapter }) => `${id}-chapter-${chapter.id}`),
        ...view.stops.flatMap(({ stop, hunks }) => [`${id}-stop-${stop.id}`, `${id}-stop-${stop.id}-badge`, ...(hunks.length ? [`${id}-stop-${stop.id}-files`] : [])]),
      ]);
      for (const id of ids) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        expect(expected).toBeDefined();
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected?.bounds.height, fill: expected?.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("walkthrough-toc");
    const texts = app.texts();
    expect(reactLight.nodes.some((node: { text?: string | null }) => Boolean(node.text))).toBe(true);
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("stop names include the visible facts and the active row is highlighted", async () => {
    const app = await openUnit("walkthrough-toc");
    expect(app.accessibility(`id:${RAIL}-stop-s1`)).toMatchObject({ role: "button", name: "1 Group hunks into stops model.ts More files: 1", disabled: false });
    expect(app.accessibility(`id:${RAIL}-stop-s2`)?.name).toContain("Outdated");
    expect(app.viewStyle(`id:${RAIL}-stop-s1`)?.backgroundColor).not.toBe(app.viewStyle(`id:${RAIL}-stop-s2`)?.backgroundColor);
  });

  test("pressing a stop selects it once", async () => {
    const app = await openUnit("walkthrough-toc");
    const active = reactLight.nodes.find((node: { testID: string | null }) => node.testID === `${RAIL}-stop-s1`)?.background;
    await app.press(`id:${RAIL}-stop-s4`);
    expect(probeCount(app, `select:${RAIL}:s4`)).toBe(1);
    await app.waitUntil(() => matchesReactColor(app.viewStyle(`id:${RAIL}-stop-s4`)?.backgroundColor, active), { timeout: 1000 });
  });

  for (const key of ["enter", "space"]) {
    test(`Tab and ${key} select the first stop once`, async () => {
      const app = await openUnit("walkthrough-toc");
      await app.keyboard.press("tab");
      await app.keyboard.press(key);
      expect(probeCount(app, `select:${RAIL}:s1`)).toBe(1);
    });
  }

  test("a new externally active stop scrolls into the short rail", async () => {
    const app = await openUnit("walkthrough-toc", {}, { case: "walkthrough-toc-scroll" });
    const frame = app.layout("id:walkthrough-toc-scroll-frame");
    if (!frame) throw new Error("Missing rail frame");
    const last = "id:walkthrough-toc-scroll-stop-s5";
    await app.press("id:walkthrough-toc-jump");
    await app.waitUntil(() => {
      const stop = app.layout(last);
      return Boolean(stop && stop.y + stop.height <= frame.y + frame.height + 1);
    });
    expect(probeCount(app, "select:walkthrough-toc-scroll:s5")).toBe(0);
  });

  test("a stop lists its first file by name and counts the others; a stop without hunks lists none", async () => {
    const app = await openUnit("walkthrough-toc");
    expect(app.texts()).toContain("model.ts");
    expect(app.texts().some((text) => text.includes("More files: 1"))).toBe(true);
    expect(app.count(`id:${RAIL}-stop-s5-files`)).toBe(0);
  });

  test("uncovered hunks are counted, reviewed files show progress, a stale stop is marked", async () => {
    const app = await openUnit("walkthrough-toc");
    expect(app.texts()).toContain("Not covered: 1");
    expect(app.count("id:walkthrough-toc-reviewed-progress")).toBe(1);
    expect(app.count(`id:${RAIL}-progress`)).toBe(0);
    expect(app.count("id:walkthrough-toc-review-without-total-progress")).toBe(0);
    for (const part of ["focus", "progress", "uncovered"]) expect(app.count(`id:walkthrough-toc-empty-${part}`)).toBe(0);
    expect(app.texts()).toContain("Read the model first.");
  });
});
