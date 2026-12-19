import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { previewDisplayMenuCases, previewDisplayMenuStates } from "../../src/ui/preview-display-menu.states";
import interactions from "../../units/preview-display-menu/interactions.json";
import reactDark from "../../units/preview-display-menu/react.dark.layout.json";
import reactLight from "../../units/preview-display-menu/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import type { ReferenceDump } from "../helpers/react-reference";

type ReferenceNode = ReferenceDump["nodes"][number] & { text?: string };

const reference = [["light", reactLight], ["dark", reactDark]] as const;
const BASE = "preview-display-menu";
const FIRST = "newest-first";
const SECOND = "collapse-description";
const id = (state: string, part?: string) => `id:${state}${part ? `-${part}` : ""}`;
const checked = (app: App, state: string, part: string) => app.accessibility(id(state, part))?.checked;

describe("PreviewDisplayMenu", () => {
  for (const [theme, react] of reference) {
    test(`matches the captured React heights, fills and texts (${theme})`, async () => {
      const app = await openUnit(BASE, { colorScheme: theme });
      for (const state of previewDisplayMenuCases(undefined)) {
        expect(app.shows(id(state.id))).toBe(true);
      }
      const nodes: readonly ReferenceNode[] = react.nodes;
      for (const node of nodes) {
        expectReactBox({ testID: node.testID, height: app.layout(id(node.testID))?.height, fill: app.viewStyle(id(node.testID))?.backgroundColor ?? null }, {
          testID: node.testID, height: node.bounds.height, fill: node.background,
        });
        if (node.text) expect(app.texts()).toContain(node.text);
      }
    });
  }

  for (const { id: scenario, from, steps } of interactions) {
    test(scenario, async () => {
      const app = await openUnit(BASE, {}, { state: from });
      expect(app.accessibility(id(from))).toMatchObject({ role: "button", name: "Display options" });
      expect(app.shows(id(from, FIRST))).toBe(false);

      for (const step of steps) {
        if ("press" in step && step.press) await app.press(id(step.press));
        else if ("hover" in step && step.hover) await app.hover(id(step.hover));
        else if ("key" in step && step.key) await app.keyboard.press(step.key === "ArrowDown" ? "down" : step.key.toLowerCase());
        else if ("waitFor" in step && step.waitFor) await app.waitFor(id(step.waitFor));
      }

      if (scenario.endsWith("-tooltip")) {
        expect(app.texts()).toContain("Display options");
        expect(app.shows(id(from, FIRST))).toBe(false);
        await app.press(id(from));
        await app.waitFor(id(from, FIRST));
        await app.waitUntil(() => !app.shows(id(from, "tooltip")));
      } else if (scenario.endsWith("-dismiss")) {
        await app.waitUntil(() => !app.shows(id(from, FIRST)));
        expect(app.accessibility(id(from))?.expanded ?? false).toBe(false);
        return;
      }

      const newest = scenario.endsWith("-newest") || scenario.endsWith("-both") || scenario.endsWith("-control-keys");
      const collapse = scenario.endsWith("-collapse") || scenario.endsWith("-both") || scenario.endsWith("-control-keys");
      expect(app.accessibility(id(from))?.expanded).toBe(true);
      expect(app.accessibility(id(from, FIRST))).toMatchObject({ role: "menuitemcheckbox", name: "Newest first", checked: String(newest) });
      expect(app.accessibility(id(from, SECOND))).toMatchObject({ role: "menuitemcheckbox", name: "Collapse description", checked: String(collapse) });
      expect(app.enabled(id(from, FIRST))).toBe(true);
      expect(app.enabled(id(from, SECOND))).toBe(true);
      expect(probeCount(app, `${from}:${FIRST}:true`)).toBe(Number(newest));
      expect(probeCount(app, `${from}:${SECOND}:true`)).toBe(Number(collapse));
      expect(probeCount(app, `${from}:${FIRST}:false`)).toBe(0);
      expect(probeCount(app, `${from}:${SECOND}:false`)).toBe(0);
    });
  }

  for (const state of previewDisplayMenuStates.filter(({ defaultOpen }) => defaultOpen)) {
    test(`${state.id} shows the supplied settings`, async () => {
      const app = await openUnit(BASE, {}, { state: state.id });
      await app.waitFor(id(state.id, FIRST));
      const newest = state.settings?.referencePreviewNewestFirst ?? false;
      const collapse = state.settings?.referencePreviewCollapseDescription ?? false;
      expect(checked(app, state.id, FIRST)).toBe(String(newest));
      expect(checked(app, state.id, SECOND)).toBe(String(collapse));

      if (state.locale === "de") await app.waitFor("text:Beschreibung einklappen");
      if (state.locale === "ar") await app.waitFor("text:الأحدث أولاً");

      await app.press(id(state.id, FIRST));
      await app.press(id(state.id, SECOND));
      expect(checked(app, state.id, FIRST)).toBe(String(!newest));
      expect(checked(app, state.id, SECOND)).toBe(String(!collapse));
      expect(probeCount(app, `${state.id}:${FIRST}:${!newest}`)).toBe(1);
      expect(probeCount(app, `${state.id}:${SECOND}:${!collapse}`)).toBe(1);
      await app.keyboard.press("escape");
      await app.waitUntil(() => !app.shows(id(state.id, FIRST)));
      await app.press(id(state.id));
      await app.waitFor(id(state.id, FIRST));
      expect(checked(app, state.id, FIRST)).toBe(String(!newest));
      expect(checked(app, state.id, SECOND)).toBe(String(!collapse));
    });
  }
});
