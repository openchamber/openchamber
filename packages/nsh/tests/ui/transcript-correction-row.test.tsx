import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { transcriptCorrectionRowStates, type TranscriptCorrectionRowState } from "../../src/ui/transcript-correction-row.states";
import interactions from "../../units/transcript-correction-row/interactions.json";
import reactDark from "../../units/transcript-correction-row/react.dark.layout.json";
import reactLight from "../../units/transcript-correction-row/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const PREFIX = "transcript-correction-row";
const selector = (id: string) => `id:${id.replace(/-info$/, "-info-trigger").replace(/-hint$/, "-info-popup")}`;
const OFF = `${PREFIX}-off`;
const LABEL = "Fix misheard words";
const LINK = "Small model settings";
const WARNING = "No Small Model is available, so dictation is inserted as heard.";
const INFO = "More information";
const JUMP = "jump:sessions:sessions.small-model";

type LayoutNode = {
  testID: string | null;
  bounds: { height: number };
  background: string | null;
  text?: string | null;
};

describe("TranscriptCorrectionRow", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches the initial React row, checkbox and info control in ${scheme}`, async () => {
      const app = await openUnit(PREFIX, { colorScheme: scheme });
      const nodes: LayoutNode[] = react.nodes;
      for (const id of [`${OFF}-frame`, OFF, `${OFF}-checkbox`, `${OFF}-info`]) {
        // React's row takes no test id of its own. Its frame holds only the row, and the live row is as high as the frame and has no fill.
        const expected = nodes.find((node) => node.testID === (id === OFF ? `${OFF}-frame` : id));
        expect(expected).toBeDefined();
        expect(app.count(selector(id))).toBe(1);
        expectReactBox({ id, height: app.layout(selector(id))?.height }, { id, height: expected?.bounds.height });
        expectReactBox({ id, fill: app.viewStyle(selector(id))?.backgroundColor ?? null }, { id, fill: expected?.background });
      }
      const textNodes = nodes.flatMap((node) => node.text ? [node.text] : []);
      expect(textNodes).toContain(LABEL);
      for (const text of textNodes) expect(app.texts()).toContain(text);
    });
  }

  for (const fixture of transcriptCorrectionRowStates) {
    const state: TranscriptCorrectionRowState = fixture;
    test(`shows the controls and footer for ${state.id}`, async () => {
      const app = await openUnit(state.id);
      const on = state.props.sttCorrectTranscript;
      await app.waitFor(`id:${state.id}`);
      const row = app.accessibility(`id:${state.id}${on ? "-row" : ""}`);
      expect(row).toMatchObject({ role: "button", pressed: String(on), disabled: false });
      expect(row?.name).toContain(state.locale === "ar" ? "تصحيح الكلمات المسموعة خطأً" : LABEL);
      expect(app.accessibility(`id:${state.id}-checkbox`)).toMatchObject({ role: "checkbox", name: state.locale === "ar" ? "تصحيح الكلمات المسموعة خطأً" : LABEL, checked: String(on), disabled: false });
      expect(app.accessibility(`id:${state.id}-info-trigger`)).toMatchObject({
        role: "button",
        name: state.locale === "ar" ? "مزيد من المعلومات" : INFO,
        expanded: false,
        disabled: false,
      });
      expect(app.count(`id:${state.id}-hint`)).toBe(0);
      if (on) {
        expect(app.accessibility(`id:${state.id}-model`)).toMatchObject({
          role: "button",
          name: state.locale === "ar" ? "إعدادات النموذج الصغير" : LINK,
          disabled: false,
        });
        await app.waitUntil(() => probeCount(app, "ensure:null") === 1);
      } else {
        expect(app.count(`id:${state.id}-model`)).toBe(0);
        expect(probeCount(app, "ensure:null")).toBe(0);
      }
      const warning = state.locale === "ar" ? "لا يتوفر نموذج صغير، لذا يُدرج الإملاء كما سُمع." : WARNING;
      expect(app.texts().includes(warning)).toBe(on && state.props.smallModel === "unavailable");
    });
  }

  for (const part of ["", "-checkbox"]) {
    test(`the pressed ${part ? "checkbox" : "row"} keeps the focus when the footer appears, so Space turns it back`, async () => {
      const from = transcriptCorrectionRowStates.find((state) => state.locale === "en" && !state.props.sttCorrectTranscript)?.id;
      if (!from) throw new Error("no state that is off");
      const app = await openUnit(from);
      await app.press(`id:${from}${part}`);
      await app.waitFor(`id:${from}-model`);
      await app.keyboard.press("space");
      expect(probeCount(app, "correction:true")).toBe(1);
      expect(probeCount(app, "correction:false")).toBe(1);
    });
  }

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const app = await openUnit(from, { clock: {} });
      const checkedAtStart = transcriptCorrectionRowStates.find((state) => state.id === from)?.props.sttCorrectTranscript === true;
      const action = id.slice(PREFIX.length + 1);
      const enables = ["row-press", "checkbox-press", "row-enter", "row-space", "checkbox-space", "info-outside-press"].includes(action);
      const disables = action === "turn-off";
      const navigates = action.startsWith("model-");
      const hintOpen = ["info-hover", "info-press", "info-key"].includes(action);

      for (const step of steps) {
        if ("press" in step && step.press !== undefined) await app.press(selector(step.press === from && checkedAtStart ? `${from}-row` : step.press));
        if ("hover" in step && step.hover !== undefined) await app.hover(selector(step.hover));
        if ("key" in step && step.key !== undefined) {
          await app.keyboard.press(step.key === "Enter" ? "return" : step.key.toLowerCase());
        }
        if ("waitFor" in step && step.waitFor !== undefined) await app.waitFor(selector(step.waitFor));
      }

      const checked = enables || (checkedAtStart && !disables);
      expect(app.accessibility(`id:${from}-checkbox`)?.checked).toBe(String(checked));
      expect(app.accessibility(`id:${from}${checked ? "-row" : ""}`)?.pressed).toBe(String(checked));
      expect(app.count(`id:${from}-model`)).toBe(checked ? 1 : 0);
      expect(probeCount(app, "correction:true")).toBe(enables ? 1 : 0);
      expect(probeCount(app, "correction:false")).toBe(disables ? 1 : 0);
      expect(probeCount(app, "ensure:null")).toBe(checkedAtStart || enables ? 1 : 0);
      expect(probeCount(app, JUMP)).toBe(navigates ? 1 : 0);

      await app.waitUntil(() => app.count(`id:${from}-info-popup`) === (hintOpen ? 1 : 0));
      expect(app.accessibility(`id:${from}-info-trigger`)?.expanded).toBe(hintOpen);
      if (hintOpen) {
        expect(app.texts().some((text) => text.includes("The dictated text goes to the Small Model's provider"))).toBe(true);
      }
    });
  }

  test("a tap opens or closes the info hint without toggling correction", async () => {
    const app = await openUnit(OFF, { platform: "ios", clock: {} });
    await app.press(`id:${OFF}-info-trigger`);
    await app.waitFor(`id:${OFF}-info-popup`);
    expect(app.accessibility(`id:${OFF}-info-trigger`)?.expanded).toBe(true);
    await app.press(`id:${OFF}-info-trigger`);
    await app.waitUntil(() => app.count(`id:${OFF}-info-popup`) === 0);
    expect(app.accessibility(`id:${OFF}-info-trigger`)?.expanded).toBe(false);
    expect(app.accessibility(`id:${OFF}-checkbox`)?.checked).toBe("false");
    expect(probeCount(app, "correction:true")).toBe(0);
    expect(probeCount(app, "correction:false")).toBe(0);
  });
});
