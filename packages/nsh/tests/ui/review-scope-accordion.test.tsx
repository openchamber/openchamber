import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import reactDark from "../../units/review-scope-accordion/react.dark.layout.json";
import reactLight from "../../units/review-scope-accordion/react.light.layout.json";
import { REVIEW_SCOPE_ACCORDION_ID, reviewFolder, reviewLargeFiles, reviewScopeAccordionFiles } from "../../src/ui/review-scope-accordion.states";
import { openUnit, probeCount } from "../helpers/open-unit";

const open = () => openUnit("review-scope-accordion");

describe("ReviewScopeAccordion", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`renders every compact entry and the pinned directory as React does in ${scheme}`, async () => {
      const app = await openUnit("review-scope-accordion", { colorScheme: scheme });
      for (const id of [
        ...reviewScopeAccordionFiles.map(({ path }) => `${REVIEW_SCOPE_ACCORDION_ID}-${path}`),
        "review-scope-empty-frame",
        `review-scope-windowed-${reviewFolder}`,
      ]) {
        const node = react.nodes.find((entry: { testID: string | null }) => entry.testID === id);
        if (!node) throw new Error(`Missing React review fixture ${id}`);
        expectReactBox({ id: node?.testID, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id: node?.testID, height: node.bounds.height, fill: node.background });
      }
    });
  }

  test("compact rows keep their file order and expose expanded state", async () => {
    const app = await open();
    const ys = reviewScopeAccordionFiles.map(({ path }) => app.layout(`id:${REVIEW_SCOPE_ACCORDION_ID}-${path}`)?.y ?? Number.NaN);
    expect(ys.every((y, index) => index === 0 || y > ys[index - 1])).toBe(true);
    const first = reviewScopeAccordionFiles[0].path;
    const button = `id:${REVIEW_SCOPE_ACCORDION_ID}-${first}-header`;
    expect(app.accessibility(button)?.name).toBe(first);
    expect(app.accessibility(button)?.role).toBe("button");
    expect(app.accessibility(button)?.expanded).toBe(false);
    for (let index = 0; index < 4; index++) await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    expect(app.accessibility(button)?.expanded).toBe(true);
    expect(probeCount(app, `toggle:${first}:true`)).toBe(1);
    await app.keyboard.press("space");
    expect(app.accessibility(button)?.expanded).toBe(false);
    expect(probeCount(app, `toggle:${first}:false`)).toBe(1);
  });

  test("the nested match pins its directory without mounting unrelated offscreen rows", async () => {
    const app = await open();
    expect(probeCount(app, `anchor:${REVIEW_SCOPE_ACCORDION_ID}`)).toBe(1);
    expect(probeCount(app, "anchor:review-scope-windowed")).toBe(0);
    expect(probeCount(app, `live:${reviewFolder}:true`)).toBe(1);
    const pinned = `id:review-scope-windowed-${reviewFolder}`;
    expect(app.shows(pinned)).toBe(true);
    expect(app.shows(`id:review-scope-windowed-${reviewLargeFiles.at(-1)?.path}`)).toBe(false);
    await app.press("id:review-pin");
    expect(app.shows(pinned)).toBe(false);
    expect(probeCount(app, `live:${reviewFolder}:false`)).toBe(1);
    await app.press("id:review-pin");
    expect(app.shows(pinned)).toBe(true);
  });

  test("a changed scope releases the old row registration before registering its replacement", async () => {
    const app = await open();
    expect(probeCount(app, `ref:${REVIEW_SCOPE_ACCORDION_ID}:true`)).toBe(1);
    await app.press("id:review-list-key");
    expect(probeCount(app, `ref:${REVIEW_SCOPE_ACCORDION_ID}:false`)).toBe(1);
    expect(probeCount(app, `ref:${REVIEW_SCOPE_ACCORDION_ID}:true`)).toBe(2);
  });
});
