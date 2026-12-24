import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { fileContentMatchSummaryStates } from "../../src/ui/file-content-match-summary.states";
import theme from "../../theme/themes/openchamber.theme.json";
import reactDark from "../../units/file-content-match-summary/react.dark.layout.json";
import reactLight from "../../units/file-content-match-summary/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

type ReferenceNode = {
  testID: string;
  bounds: { width: number; height: number };
  background: string | null;
  text: string | null;
};

describe("FileContentMatchSummary", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`draws every state with React's geometry and fills (${scheme})`, async () => {
      const app = await openUnit("file-content-match-summary", { colorScheme: scheme });
      const nodes: ReferenceNode[] = react.nodes;
      const texts = app.texts();

      for (const { id } of fileContentMatchSummaryStates) {
        for (const testID of [id, `${id}-frame`, `${id}-name`, `${id}-directory`, `${id}-line`, `${id}-preview`]) {
          const selector = `id:${testID}`;
          const expected = nodes.find((node) => node.testID === testID);
          expect(expected?.testID).toBe(testID);
          if (expected && (expected.bounds.width === 0 || expected.bounds.height === 0)) {
            expect({ testID, shown: app.shows(selector) }).toEqual({ testID, shown: false });
            continue;
          }
          expect(app.count(selector)).toBe(1);
          expectReactBox({ id: expected?.testID, height: app.layout(selector)?.height }, { id: expected?.testID, height: expected?.bounds.height });
          expectReactBox({ id: testID, fill: app.viewStyle(selector)?.backgroundColor ?? null }, {
            id: testID, fill: expected?.background,
          });
          if (expected?.text) expect(texts).toContain(expected.text);
        }
      }
    });

    test(`highlights the matching runs inside one line of preview text (${scheme})`, async () => {
      const app = await openUnit("file-content-match-summary", { colorScheme: scheme });
      const base = "id:file-content-match-summary-base";
      const cut = "id:file-content-match-summary-cut-start";
      const preview = `${base}-preview`;
      const plain = app.spanStyle(`${preview} >> text:return`);
      const matched = app.spanStyle(`${preview} >> text:needle >> nth=0`);
      // The layout capture keeps no fill for a run inside a line, so this is what Chromium computed for React's bg-primary/25.
      const matchFill = theme.cssVars[scheme]["match-mark"];
      for (const run of [`${preview} >> text:needle >> nth=0`, `${preview} >> text:needle >> nth=1`, `${cut}-preview >> text:fallback`]) {
        expectReactBox({ id: run, fill: app.spanStyle(run).backgroundColor ?? null }, { id: run, fill: matchFill });
      }

      expect(app.texts()).toContain("return needle + needle;");
      expect(app.texts()).toContain("…cache.get(key) ?? fallback;");
      expect(matched.color).toBe(app.spanStyle(`${base}-name >> text:search.ts`).color);
      expect(plain.color).toBe(app.spanStyle(`${base}-line >> text:42`).color);
      expect(plain.backgroundColor ?? null).toBeNull();
      expect(app.spanStyle("id:file-content-match-summary-root-file-preview >> text:Project documentation").backgroundColor ?? null).toBeNull();
    });
  }

  test("shows the basename and marked directory separately, and mirrors the header in RTL", async () => {
    const app = await openUnit("file-content-match-summary");
    expect(app.texts()).toContain("search.ts");
    expect(app.texts()).toContain("\u200Esrc\u200E");
    expect(app.texts()).toContain("\u200E.config/locale\u200E");
    expect(app.texts()).toContain("5012");
    expect(app.shows("id:file-content-match-summary-root-file-directory")).toBe(false);
    expect(app.shows("id:file-content-match-summary-empty-preview-preview")).toBe(false);
    const rootFile = app.layout("id:file-content-match-summary-root-file")!;
    const rootLine = app.layout("id:file-content-match-summary-root-file-line")!;
    expect(rootLine.x + rootLine.width).toBe(rootFile.x + rootFile.width);

    const base = "id:file-content-match-summary-base";
    const rtl = "id:file-content-match-summary-rtl";
    expect(app.layout(`${base}-name`)?.x ?? 0).toBeLessThan(app.layout(`${base}-line`)?.x ?? 0);
    expect(app.layout(`${rtl}-name`)?.x ?? 0).toBeGreaterThan(app.layout(`${rtl}-line`)?.x ?? 0);
    expect(app.count("role:button")).toBe(0);
  });
});
