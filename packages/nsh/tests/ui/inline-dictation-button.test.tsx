import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { inlineDictationButtonStates, inlineDictationStatesFor, inlineDictationUnit } from "../../src/ui/inline-dictation-button.states";
import type { InlineDictationScenario } from "../../src/ui/inline-dictation-button.states";
import interactions from "../../units/inline-dictation-button/interactions.json";
import { PROBE_KEY } from "../../harness/probe";
import reactDark from "../../units/inline-dictation-button/react.dark.layout.json";
import reactLight from "../../units/inline-dictation-button/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactBox } from "../helpers/react-box";
import { expectReferenceBoxes, referenceState } from "../helpers/react-reference";

const unit = inlineDictationUnit;
const base = `${unit}-base`;
const disabled = `${unit}-disabled`;
const startLabel = "Start dictation";
const byID = (id: string) => `id:${id}`;
const scenarioUnit = (scenario: InlineDictationScenario) => scenario === "matrix" ? unit : `${unit}-${scenario}`;
const startCall = (id: string) => `${id}:start:${id}:field:${id}:panel:false`;
const statusActions = {
  cancelled: { event: "cancel", label: "Discard dictation", uploading: false },
  finished: { event: "finish", label: "Insert transcript", uploading: true },
  discarded: { event: "discard", label: "Discard recording", uploading: false },
  retried: { event: "retry", label: "Retry transcription", uploading: true },
  "partial-inserted": { event: "acceptPartial", label: "Insert transcript", uploading: false },
};

function expectStatusAction(app: App, id: string, event: string, uploading: boolean) {
  expect(probeCount(app, `${id}:${event}`)).toBe(1);
  if (uploading) expect(app.texts()).toContain("Transcribing...");
  else expectButton(app, byID(id), startLabel);
  if (event === "acceptPartial") {
    const view = inlineDictationButtonStates.find((state) => state.id === id)?.view;
    expect(probeCount(app, `${id}:transcript:${view?.partialTranscript}`)).toBe(1);
  }
}

function expectButton(app: App, selector: string, label: string, isDisabled = false) {
  const node = app.accessibility(selector);
  expect(node?.role).toBe("button");
  expect(node?.name).toBe(label);
  expect(node?.disabled === true).toBe(isDisabled);
}

describe("InlineDictationButton", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`renders every matrix state with React's height, fill and text (${scheme})`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const state of inlineDictationStatesFor("matrix")) {
        const drawn = state.draws === "status" ? `${state.id}-status` : state.id;
        expect(react.nodes.some((node: { testID: string | null }) => node.testID === drawn)).toBe(true);
        expect(app.count(byID(drawn))).toBe(1);
        expect(app.layout(byID(drawn))?.height).toBeGreaterThan(0);
        if (state.draws === "start") expectButton(app, byID(state.id), startLabel, state.props.disabled);
      }
      expectReferenceBoxes(app, react);
      expect(app.texts()).toContain("Transcribing...");
      const visibleText = app.texts().join("");
      for (const node of react.nodes) if (node.text) expect(visibleText).toContain(node.text);
    });

    for (const interaction of interactions) {
      test(`${interaction.id} (${scheme})`, async () => {
        const id = interaction.from;
        const app = await openUnit(unit, { platform: "linux", colorScheme: scheme, clock: {} }, { state: id });
        const actionName = interaction.id.slice(unit.length + 1);
        const statusAction = Object.entries(statusActions).find(([name]) => name === actionName)?.[1];
        if (statusAction) expectButton(app, `label:${statusAction.label}`, statusAction.label);
        const tooltip = byID(`${id}-tooltip`);
        const restFill = app.viewStyle(byID(id))?.backgroundColor ?? null;
        expect(app.shows(tooltip)).toBe(false);

        for (const step of interaction.steps) {
          if ("hover" in step && step.hover) {
            await app.hover(byID(step.hover));
            expect(app.shows(tooltip)).toBe(false);
          }
          if ("press" in step && step.press) await app.press(byID(step.press));
          if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
          if (step.waitFor) await app.waitFor(byID(step.waitFor));
        }

        if (statusAction) {
          expectStatusAction(app, id, statusAction.event, statusAction.uploading);
          return;
        }

        if (interaction.id.endsWith("-clicked") || interaction.id.endsWith("-enter") || interaction.id.endsWith("-space")) {
          expect(app.shows(byID(id))).toBe(false);
          expect(app.texts()).toContain("Transcribing...");
          expect(probeCount(app, startCall(id))).toBe(1);
          expect(probeCount(app, `${id}:transcript:A transcript for this field.`)).toBe(1);
          return;
        }

        expect(probeCount(app, startCall(id))).toBe(0);
        if (interaction.id.endsWith("-dismissed")) {
          await app.clock?.runFor(200);
          expect(app.shows(tooltip)).toBe(false);
          expect(app.viewStyle(byID(id))?.backgroundColor ?? null).not.toBe(restFill);
        } else {
          await app.clock?.runFor(300);
          expect(app.texts()).toContain(startLabel);
          expect(app.layout(tooltip)!.y + app.layout(tooltip)!.height + 6).toBe(app.layout(byID(id))?.y);
          if (id === base && interaction.id.endsWith("-hover")) {
            expectReactBox({ id, hover: app.viewStyle(byID(id))?.backgroundColor ?? null }, {
              id, hover: referenceState(react, id, "hover"),
            });
          }
          if (interaction.id.endsWith("-focused")) {
            expect(app.viewStyle(byID(id))?.backgroundColor ?? null).not.toBe(restFill);
          }
        }
      });
    }
  }

  test("the disabled microphone refuses a press", async () => {
    const app = await openUnit(unit, { clock: {} }, { state: disabled });
    expectButton(app, byID(disabled), startLabel, true);
    expect(app.enabled(byID(disabled))).toBe(false);
    await expect(app.press(byID(disabled))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    await app.keyboard.press("tab");
    await app.clock?.runFor(350);
    expect(app.shows(byID(`${disabled}-tooltip`))).toBe(false);
    expect(app.shows(byID(disabled))).toBe(true);
    expect(app.storage()[PROBE_KEY]).toBeUndefined();
  });

  test("an existing idle recording keeps the microphone visible while the host ignores a second start", async () => {
    const id = `${unit}-idle-recording`;
    const app = await openUnit(unit, {}, { state: id });
    await app.press(byID(id));
    expect(probeCount(app, `${id}:start:${id}:field:${id}:panel:undefined`)).toBe(1);
    expect(probeCount(app, `${id}:transcript:A transcript for this field.`)).toBe(0);
    expectButton(app, byID(id), startLabel);
  });

  test("a held finger shows the tooltip without starting dictation; release starts its dismissal timer", async () => {
    const app = await openUnit(unit, { platform: "ios", clock: {} }, { state: base });
    const tooltip = byID(`${base}-tooltip`);
    await app.touch([{ id: 1, actions: [{ type: "down", target: byID(base) }] }]);
    await app.clock?.runFor(500);
    expect(app.shows(tooltip)).toBe(false);
    await app.waitFor(tooltip);
    await app.touch([{ id: 1, actions: [{ type: "up" }] }]);
    expect(probeCount(app, startCall(base))).toBe(0);
    await app.clock?.runFor(1800);
    expect(app.shows(tooltip)).toBe(false);
    await app.press(byID(base));
    expect(probeCount(app, startCall(base))).toBe(1);
  });

  for (const scenario of ["settings-off", "unsupported", "rtl"] as const) {
    test(`renders only the controls allowed by ${scenario}`, async () => {
      const app = await openUnit(scenarioUnit(scenario));
      await app.waitFor(byID("fixture"));
      for (const { id, draws } of inlineDictationButtonStates.filter((state) => state.scenario === scenario)) {
        expect(app.count(byID(`${id}-frame`))).toBe(1);
        expect(app.count(byID(id))).toBe(Number(draws === "start"));
        expect(app.count(byID(`${id}-status`))).toBe(Number(draws === "status"));
        if (draws === "nothing") expect(app.layout(byID(`${id}-frame`))?.height).toBe(0);
      }
      if (scenario === "rtl") {
        expectButton(app, byID(`${unit}-rtl-start`), "بدء الإملاء");
        const frame = app.layout(byID(`${unit}-rtl-start-frame`))!;
        const control = app.layout(byID(`${unit}-rtl-start`))!;
        expect(control.x + control.width).toBe(frame.x + frame.width);
      }
      if (scenario === "settings-off") expectButton(app, "label:Discard dictation", "Discard dictation");
    });
  }

  for (const [name, { event, label, uploading }] of Object.entries(statusActions)) {
    test(`pressing ${label} forwards ${event} once`, async () => {
      const id = interactions.find(({ id }) => id === `${unit}-${name}`)!.from;
      const app = await openUnit(unit, {}, { state: id });
      const button = `label:${label}`;
      expectButton(app, button, label);
      if (id === `${unit}-failed`) expect(app.count("label:Insert transcript")).toBe(0);
      await app.press(button);
      expectStatusAction(app, id, event, uploading);
    });
  }
});
