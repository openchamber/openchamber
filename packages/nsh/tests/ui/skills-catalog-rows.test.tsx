import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { skillsCatalogRowsStates } from "../../src/ui/skills-catalog-rows.states";
import reactDark from "../../units/skills-catalog-rows/react.dark.layout.json";
import reactLight from "../../units/skills-catalog-rows/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";
import { expectReactBox } from "../helpers/react-box";
import { heightAroundTexts } from "../helpers/wrapped-text";

const LINE = 18;
const ROW_AROUND_TEXT = 17;
const WRAPPED = t("settings.skills.catalog.page.empty.noSkillsDescription");
const liveRow = (index: number) => `id:skills-catalog-rows-live-skill-${index}`;
const scroller = "id:skills-catalog-rows-scroll";
const offset = (y: number) => `id:skills-catalog-rows-offset-${y}`;

describe("SkillsCatalogRows", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("skills-catalog-rows", { colorScheme: scheme });
      for (const { id } of skillsCatalogRowsStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        const layout = app.layout(`id:${id}`);
        const room = (expected?.bounds.height ?? 0) > 0;
        expect({ id, drawn: layout !== null, reference: !!expected }).toEqual({ id, drawn: room, reference: true });
        if (!expected || !layout) continue;
        let height: number = layout.height;
        let reactHeight: number = expected.bounds.height;
        if (id === "skills-catalog-rows-narrow") {
          // The first row's text wraps, and the test host's letters take another number of lines than React's.
          const row = react.nodes.find((node: { testID: string | null }) => node.testID === `${id}-skill-1`);
          height = heightAroundTexts(height, [{ height: app.layout(`text:${WRAPPED}`)?.height, line: LINE }]);
          reactHeight = heightAroundTexts(reactHeight, [{ height: row.bounds.height - ROW_AROUND_TEXT, line: LINE }]);
        }
        // React measures the last mounted row before the next one mounts, so that row still lacks its 1 px divider.
        if (id === "skills-catalog-rows-virtual") reactHeight += 1;
        expectReactBox({ id, height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: reactHeight, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("skills-catalog-rows");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("mounts every row below 100, in order", async () => {
    const app = await openUnit("skills-catalog-rows", {}, { count: "99" });
    const first = app.layout(liveRow(1));
    expect(first).not.toBeNull();
    if (!first) return;
    for (let index = 1; index <= 99; index += 1) {
      expect(app.layout(liveRow(index))?.y).toBe(first.y + (index - 1) * 84);
    }
  });

  for (const count of [100, 101, 8451]) {
    test(`mounts only nearby rows with ${count} skills`, async () => {
      const app = await openUnit("skills-catalog-rows", {}, { count: String(count) });
      await app.waitUntil(() => app.count(liveRow(1)) === 1);
      const rows = app.texts().filter((text) => text.startsWith("skill-"));
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.length).toBeLessThan(30);
      expect(rows[0]).toBe("skill-1");
      expect(app.layout(liveRow(30))).toBeNull();
      expect(app.layout(liveRow(count))).toBeNull();
    });
  }

  test("keeps the page offset when crossing the threshold in both directions", async () => {
    const app = await openUnit("skills-catalog-rows", {}, { count: "99" });
    await app.scroll(scroller, 250);
    await app.waitUntil(() => app.count(offset(250)) === 1);

    await app.host.send("skills-catalog-rows:set-count", 101);
    await app.waitUntil(() => app.count(liveRow(1)) === 1 && app.layout(liveRow(99)) === null);
    expect(app.count(offset(250))).toBe(1);

    await app.host.send("skills-catalog-rows:set-count", 99);
    await app.waitUntil(() => app.layout(liveRow(99)) !== null);
    expect(app.count(offset(250))).toBe(1);
  });

  test("measures a taller row and reaches the last skill through the outer scroller", async () => {
    const app = await openUnit("skills-catalog-rows", {}, { count: "101", tallFirstRow: "true" });
    await app.waitUntil(() => {
      const first = app.layout(liveRow(1));
      const second = app.layout(liveRow(2));
      return !!first && !!second && second.y - first.y === 120;
    });
    await app.scroll(scroller, 10_000);
    await app.waitUntil(() => app.count(liveRow(101)) === 1);
    expect(app.count(liveRow(1))).toBe(0);
  });
});
