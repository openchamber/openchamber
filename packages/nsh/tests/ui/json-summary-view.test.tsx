import { expectReactBox, matchesReactHeight } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { jsonSummaryViewStates, summaryIssueUrl, summaryLongValue } from "../../src/ui/json-summary-view.states";
import interactions from "../../units/json-summary-view/interactions.json";
import reactDark from "../../units/json-summary-view/react.dark.layout.json";
import reactLight from "../../units/json-summary-view/react.light.layout.json";
import { isEmptyInBoth } from "../helpers/empty-box";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "json-summary-view";
const outer = `${unit}-nested-field-outer`;
const result = `${outer}-field-result`;
const link = `${unit}-identity-field-url-link`;
const preview = 'Result · model-1 · GPT-6.1 · { model: "GPT-6.1", provider: "OpenAI", … }';
const selector = (id: string) => `id:${id}`;

function disclosure(app: App, id: string, name: string, expanded: boolean) {
  expect(app.accessibility(selector(`${id}-summary`))).toMatchObject({ role: "button", name, expanded, disabled: false });
}

describe("JsonSummaryView", () => {
  for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`draws each state with React's height, fill and text (${scheme})`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const { id } of jsonSummaryViewStates) {
        const expected = reference.nodes.find((node: { testID: string }) => node.testID === id);
        if (!expected) throw new Error(`Missing React layout for ${id}`);
        if (isEmptyInBoth(app, id, expected)) continue;
        expect(app.count(selector(id))).toBe(1);
        expectReactBox({ id: expected?.testID, height: app.layout(selector(id))?.height }, { id: expected?.testID, height: expected?.bounds.height });
        expectReactBox({ id, fill: app.viewStyle(selector(id))?.backgroundColor ?? null }, { id, fill: expected?.background });
      }
      const texts = app.texts();
      expect(texts).toContain("OPE-266 · Refresh git status");
      for (const node of reference.nodes) {
        if (!node.text) continue;
        expect(texts).toContain(node.text);
        if (node.testID.endsWith("-summary")) {
          expect(app.accessibility(selector(node.testID))).toMatchObject({ role: "button", name: node.text, disabled: false });
        }
        if (node.testID.endsWith("-link")) {
          expect(app.accessibility(selector(node.testID))).toMatchObject({ role: "link", name: node.text, disabled: false });
        }
      }
    });
  }

  test("prioritizes identity, links only HTTP(S), and keeps summaries flat", async () => {
    const app = await openUnit(unit);
    expect(app.texts()).toContain("OPE-266 · Refresh git status");
    expect(app.texts()).not.toContain("Ignored fallback");
    expect(app.accessibility(selector(link))).toMatchObject({ role: "link", name: summaryIssueUrl });
    expect(app.accessibility("role:link[http://example.test/rtl]")).not.toBeNull();
    expect(app.accessibility("role:link[ftp://example.test]")).toBeNull();
    expect(app.accessibility("role:link[https://]")).toBeNull();
    expect(app.texts()).toContain("ftp://example.test");
    expect(app.texts()).toContain("https://");
    expect(app.spanStyle(`text:${summaryIssueUrl}`).underline).toBe(true);
    disclosure(app, `${unit}-identity-field-relations`, "Relations", true);
    expect(app.viewStyle(selector(`${unit}-identity`))?.backgroundColor ?? null).toBeNull();
  });

  test("reports array counts, identity fallbacks, and primitive values", async () => {
    const app = await openUnit(unit);
    disclosure(app, `${unit}-arrays`, "(2)", true);
    disclosure(app, `${unit}-arrays-1-field-issues`, "Issues (1)", false);
    disclosure(app, `${unit}-named-array-field-issues`, "Issues (1)", true);
    disclosure(app, `${unit}-named-array-field-issues-0`, "OPE-1 · Example issue", false);
    disclosure(app, `${unit}-empty-array`, "(0)", true);
    expect(matchesReactHeight(app.layout(selector(`${unit}-empty-record`))?.height, 0)).toBe(true);
    for (const text of ["Camel Case", "Snake case", "Kebab case", "1200", "false", "true", "null", "No key", "42"]) {
      expect(app.texts()).toContain(text);
    }
  });

  test("distinguishes empty and nonempty containers and leaves previews off open headers", async () => {
    const app = await openUnit(unit);
    disclosure(app, outer, "Outer", true);
    disclosure(app, result, preview, false);
    disclosure(app, `${unit}-previews-field-items-0`, '{ model: "GPT-6.1", provider: "OpenAI" }', false);
    disclosure(app, `${unit}-previews-field-items-1`, "{}", false);
    disclosure(app, `${unit}-previews-field-items-2`, "{ errors: [], metadata: {} }", false);
    disclosure(app, `${unit}-previews-field-items-3`, "{ array: […], object: {…} }", false);
    disclosure(app, `${unit}-identity-only-field-items-0`, "record-1", false);
    disclosure(app, `${unit}-identity-only-field-items-1`, "Title only", false);
    expect(app.count(selector(`${result}-body`))).toBe(0);
    expect(app.count(selector(`${outer}-body`))).toBe(1);
  });

  test("bounds long previews by code point and keeps narrow headers on one line", async () => {
    const app = await openUnit(unit);
    const narrow = `${unit}-narrow-field-outer-field-inner-summary`;
    const emoji = `${unit}-emoji-field-outer-field-inner-summary`;
    expect(app.accessibility(selector(narrow))?.name).toBe(`Inner · { value: "${summaryLongValue.slice(0, 83)}…`);
    expect(app.layout(selector(narrow))?.height).toBe(30);
    const emojiPreview = app.accessibility(selector(emoji))?.name ?? "";
    expect(emojiPreview).toBe(`Inner · { value: "${"😀".repeat(83)}…`);
    expect(Array.from(emojiPreview.slice("Inner · ".length))).toHaveLength(94);
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openUnit(unit, { platform: "linux" }, { case: interaction.from });
      const initialTextColor = interaction.id.endsWith("summary-hover") ? app.spanStyle("text:Outer").color : undefined;
      for (const step of interaction.steps) {
        if ("press" in step && step.press) await app.press(selector(step.press));
        else if ("hover" in step) await app.hover(selector(step.hover));
        else if ("waitFor" in step && step.waitFor) await app.waitFor(selector(step.waitFor));
        else if ("focus" in step) {
          expect(step.focus).toBe(link);
          await app.keyboard.press("tab");
        } else if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
      }
      if (interaction.id.endsWith("expanded") || interaction.id.endsWith("child-retained")) {
        disclosure(app, outer, "Outer", true);
        disclosure(app, result, "Result · model-1 · GPT-6.1", true);
        expect(app.count(selector(`${result}-body`))).toBe(1);
        expect(app.texts()).not.toContain(preview);
      } else if (interaction.id.endsWith("collapsed") || interaction.id.endsWith("keyboard-closed")) {
        disclosure(app, outer, "Outer · { result: {…} }", false);
        expect(app.count(selector(`${result}-summary`))).toBe(0);
      } else if (interaction.id.endsWith("link-pressed") || interaction.id.endsWith("link-keyboard")) {
        await app.waitUntil(() => probeCount(app, `open:${summaryIssueUrl}`) === 1);
        expect(probeCount(app, `open:${summaryIssueUrl}`)).toBe(1);
      } else if (interaction.id.endsWith("link-hover")) {
        expect(Math.round((app.viewStyle(selector(link))?.effectiveOpacity ?? 0) * 100)).toBe(80);
        expect(probeCount(app, `open:${summaryIssueUrl}`)).toBe(0);
      } else {
        disclosure(app, outer, "Outer", true);
        disclosure(app, result, preview, false);
        if (initialTextColor) expect(app.spanStyle("text:Outer").color).not.toBe(initialTextColor);
      }
    });
  }
});
