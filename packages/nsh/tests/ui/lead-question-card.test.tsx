import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import {
  leadQuestionCardFixture as fixture,
  leadQuestionCardItems as items,
  leadQuestionCardPart as part,
  leadQuestionCardStates as states,
  type LeadQuestionCardAction,
  type LeadQuestionCardState,
} from "../../src/ui/lead-question-card.states";
import detailsClosedAgainDark from "../../units/lead-question-card-details-closed-again/react.dark.layout.json";
import detailsClosedAgainLight from "../../units/lead-question-card-details-closed-again/react.light.layout.json";
import detailsOpenDark from "../../units/lead-question-card-details-open/react.dark.layout.json";
import detailsOpenLight from "../../units/lead-question-card-details-open/react.light.layout.json";
import disabledDetailsOpenDark from "../../units/lead-question-card-disabled-details-open/react.dark.layout.json";
import disabledDetailsOpenLight from "../../units/lead-question-card-disabled-details-open/react.light.layout.json";
import disabledOptionClickDark from "../../units/lead-question-card-disabled-option-click/react.dark.layout.json";
import disabledOptionClickLight from "../../units/lead-question-card-disabled-option-click/react.light.layout.json";
import noteOnlyStagedDark from "../../units/lead-question-card-note-only-staged/react.dark.layout.json";
import noteOnlyStagedLight from "../../units/lead-question-card-note-only-staged/react.light.layout.json";
import noteOpenDark from "../../units/lead-question-card-note-open/react.dark.layout.json";
import noteOpenLight from "../../units/lead-question-card-note-open/react.light.layout.json";
import noteTypedDark from "../../units/lead-question-card-note-typed/react.dark.layout.json";
import noteTypedLight from "../../units/lead-question-card-note-typed/react.light.layout.json";
import pickedChangeDark from "../../units/lead-question-card-picked-change/react.dark.layout.json";
import pickedChangeLight from "../../units/lead-question-card-picked-change/react.light.layout.json";
import pickedDark from "../../units/lead-question-card-picked/react.dark.layout.json";
import pickedLight from "../../units/lead-question-card-picked/react.light.layout.json";
import pickedWithNoteChangeDark from "../../units/lead-question-card-picked-with-note-change/react.dark.layout.json";
import pickedWithNoteChangeLight from "../../units/lead-question-card-picked-with-note-change/react.light.layout.json";
import pickedWithNoteDark from "../../units/lead-question-card-picked-with-note/react.dark.layout.json";
import pickedWithNoteLight from "../../units/lead-question-card-picked-with-note/react.light.layout.json";
import reactDark from "../../units/lead-question-card/react.dark.layout.json";
import reactLight from "../../units/lead-question-card/react.light.layout.json";
import recommendedFocusTooltipDark from "../../units/lead-question-card-recommended-focus-tooltip/react.dark.layout.json";
import recommendedFocusTooltipLight from "../../units/lead-question-card-recommended-focus-tooltip/react.light.layout.json";
import stagedChangeDark from "../../units/lead-question-card-staged-change/react.dark.layout.json";
import stagedChangeLight from "../../units/lead-question-card-staged-change/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReferenceBoxes, referenceState, type ReferenceDump } from "../helpers/react-reference";

const unit = "lead-question-card";
const id = (scope: string, name: string) => `id:${part(scope, name)}`;
const full = (name: string) => id("full", name);
const tooltip = `id:${fixture.tooltipId}`;

const references = {
  rest: { light: reactLight, dark: reactDark },
  "title-hover": { light: reactLight, dark: reactDark },
  "details-open": { light: detailsOpenLight, dark: detailsOpenDark },
  "details-keyboard": { light: detailsOpenLight, dark: detailsOpenDark },
  "details-closed-again": { light: detailsClosedAgainLight, dark: detailsClosedAgainDark },
  "option-hover-tooltip": { light: reactLight, dark: reactDark },
  "recommended-focus-tooltip": { light: recommendedFocusTooltipLight, dark: recommendedFocusTooltipDark },
  "plain-option-hover": { light: reactLight, dark: reactDark },
  "note-toggle-hover": { light: reactLight, dark: reactDark },
  "note-open": { light: noteOpenLight, dark: noteOpenDark },
  "note-open-keyboard": { light: noteOpenLight, dark: noteOpenDark },
  "note-typed": { light: noteTypedLight, dark: noteTypedDark },
  "note-only-staged": { light: noteOnlyStagedLight, dark: noteOnlyStagedDark },
  picked: { light: pickedLight, dark: pickedDark },
  "picked-with-note": { light: pickedWithNoteLight, dark: pickedWithNoteDark },
  "picked-change": { light: pickedChangeLight, dark: pickedChangeDark },
  "picked-with-note-change": { light: pickedWithNoteChangeLight, dark: pickedWithNoteChangeDark },
  "staged-change-hover": { light: reactLight, dark: reactDark },
  "staged-change": { light: stagedChangeLight, dark: stagedChangeDark },
  "disabled-details-open": { light: disabledDetailsOpenLight, dark: disabledDetailsOpenDark },
  "disabled-option-click": { light: disabledOptionClickLight, dark: disabledOptionClickDark },
} satisfies Record<string, Record<"light" | "dark", ReferenceDump>>;

const tabStops = [part("full", "title-toggle"), part("full", "option:keep"), part("full", "option:drop"), part("full", "option:ask"), part("full", "note-toggle")];

const textOf = (reference: { nodes: readonly { testID: string; text?: string | null }[] }, testID: string) =>
  reference.nodes.find((node) => node.testID === testID)?.text ?? null;

const effectOf = (option: string) => items.find((item) => item.scope === "full")?.options.find(({ id: name }) => name === option)?.effect;

const touchState = (state: LeadQuestionCardState) => state.actions.some((action) => action.do === "touch-hold");

async function play(app: App, action: LeadQuestionCardAction) {
  switch (action.do) {
    case "hover":
      await app.hover(`id:${action.target}`);
      return;
    case "click":
      await app.press(`id:${action.target}`);
      return;
    case "tab-to":
      for (let stop = 0; stop <= tabStops.indexOf(action.target); stop += 1) await app.keyboard.press("tab");
      return;
    case "press":
      await app.keyboard.press(action.key === " " ? "space" : "enter");
      return;
    case "type":
      await app.type(full("note"), action.text);
      return;
    case "touch-hold":
      await app.longPress(`id:${action.target}`);
      return;
    case "touch-release":
      return;
  }
}

async function reach(app: App, state: LeadQuestionCardState) {
  for (const action of state.actions) {
    if (action.do === "click" && !app.enabled(`id:${action.target}`)) await expect(app.press(`id:${action.target}`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    else await play(app, action);
  }
  const target = state.waitFor?.match(/data-testid="([^"]+)"/)?.[1];
  if (target) await app.waitFor(`id:${target}`);
  await app.wait(target === fixture.tooltipId ? 300 : 0);
}

describe("LeadQuestionCard", () => {
  for (const scheme of ["light", "dark"] as const) {
    for (const state of states.filter((candidate) => !touchState(candidate))) {
      test(`${state.id} has the React heights, fills and opacity (${scheme})`, async () => {
        const app = await openUnit(unit, { platform: "linux", colorScheme: scheme });
        await reach(app, state);
        const reference = new Map(Object.entries(references)).get(state.id)?.[scheme];
        expect(reference).toBeDefined();
        if (!reference) return;
        const hovered = state.actions.find((action) => action.do === "hover")?.target;
        const focused = state.id === "details-keyboard" ? part("full", "title-toggle") : undefined;
        expectReferenceBoxes(app, reference, [hovered, focused].filter((target) => target !== undefined));
        if (hovered) expectReferenceBoxes(app, { nodes: reference.nodes.filter((node) => node.testID === hovered).map((node) => ({ ...node, background: referenceState(reference, hovered, "hover") })) });
        // React's :focus-visible rule fills the focused title with --interactive-hover; no resting page can show it.
        if (focused) expect(app.viewStyle(`id:${focused}`)?.backgroundColor ?? null).toBe(scheme === "light" ? "#0000000a" : "#ffffff0f");
        for (const node of reference.nodes) expect({ id: node.testID, shown: app.shows(`id:${node.testID}`) }).toEqual({ id: node.testID, shown: true });
      });
    }
  }

  test("the recommended option comes first and the effects pair with their labels", async () => {
    const app = await openUnit(unit, { platform: "linux" });
    expect(app.layout(full("option:keep"))!.x).toBeLessThan(app.layout(full("option:drop"))!.x);
    expect(app.texts()).toContain(textOf(reactLight, part("full", "meta")));
    expect(app.accessibility(full("title-toggle"))?.expanded).toBe(false);
    expect(app.shows(full("details"))).toBe(false);

    await app.press(full("title-toggle"));
    expect(app.accessibility(full("title-toggle"))?.expanded).toBe(true);
    for (const option of ["keep", "drop"]) {
      const label = app.layout(full(`effect-label:${option}`))!;
      const effect = app.layout(full(`effect-text:${option}`))!;
      expect(effect.y).toBe(label.y);
      expect(effect.x).toBeGreaterThan(label.x);
      expect(app.texts()).toContain(textOf(detailsOpenLight, part("full", `effect-text:${option}`)));
    }
    expect(app.count(full("effect:ask"))).toBe(0);
    expect(app.layout(full("effect:keep"))!.y).toBeLessThan(app.layout(full("effect:drop"))!.y);
    expect(app.texts()).toContain(textOf(detailsOpenLight, part("full", "about")));

    await app.press(full("title-toggle"));
    expect(app.shows(full("details"))).toBe(false);
    expect(probeCount(app, "pick:full")).toBe(0);
  });

  test("a card without about or effects has a plain title and no details toggle", async () => {
    const app = await openUnit(unit, { platform: "linux" });
    expect(app.count(id("plain", "title-toggle"))).toBe(0);
    expect(app.count(id("plain", "question"))).toBe(0);
    expect(app.count(id("noted", "title-toggle"))).toBe(0);
    expect(app.shows(id("plain", "note-toggle"))).toBe(true);
  });

  test("the note toggle opens a focused note on the same card, and note-only answers once", async () => {
    const app = await openUnit(unit, { platform: "linux" });
    const title = items.find((item) => item.scope === "full")!.title;
    expect(app.accessibility(full("note-toggle"))?.name).toContain(title);

    await app.press(full("note-toggle"));
    expect(probeCount(app, "open-note:full")).toBe(1);
    expect(app.count(full("note-toggle"))).toBe(0);
    expect(app.enabled(full("note-only"))).toBe(false);
    await app.keyboard.press("o");
    expect(app.value(full("note"))).toBe("o");
    expect(app.enabled(full("note-only"))).toBe(true);

    await app.clear(full("note"));
    expect(app.shows(full("note"))).toBe(true);
    expect(app.enabled(full("note-only"))).toBe(false);
    await app.type(full("note"), fixture.typedNote);
    await app.press(full("note-only"));
    expect(probeCount(app, "note-only:full")).toBe(1);
    expect(app.texts()).toContain(fixture.typedNote);
    expect(app.texts()).toContain(textOf(noteOnlyStagedLight, part("full", "answer-pick")));
    expect(app.count(full("note"))).toBe(0);

    await app.press(full("change"));
    expect(probeCount(app, "change:full")).toBe(1);
    expect(app.value(full("note"))).toBe(fixture.typedNote);
  });

  test("Enter on the focused note toggle opens the note and keeps typing in it", async () => {
    const app = await openUnit(unit, { platform: "linux" });
    await play(app, { do: "tab-to", target: part("full", "note-toggle") });
    await app.keyboard.press("enter");
    await app.waitFor(full("note"));
    await app.keyboard.press("k");
    expect(app.value(full("note"))).toBe("k");
  });

  test("a pick stages the answer and Change brings the same question back", async () => {
    const app = await openUnit(unit, { platform: "linux" });
    await app.press(full("option:drop"));
    expect(probeCount(app, "pick:full")).toBe(1);
    expect(app.texts()).toContain(textOf(pickedLight, part("full", "answer-pick")));
    expect(app.count(full("answer-note"))).toBe(0);
    await app.press(full("change"));
    expect(app.shows(full("option:drop"))).toBe(true);
    expect(app.count(full("note"))).toBe(0);
  });

  test("a staged answer's note reopens with Change", async () => {
    const app = await openUnit(unit, { platform: "linux" });
    expect(app.texts()).toContain(textOf(reactLight, part("staged", "answer-note")));
    await app.press(id("staged", "change"));
    expect(probeCount(app, "change:staged")).toBe(1);
    expect(app.value(id("staged", "note"))).toBe(textOf(reactLight, part("staged", "answer-note")));
  });

  test("disabled cards take no answer but still open their details", async () => {
    const app = await openUnit(unit, { platform: "linux" });
    for (const name of ["option:csv", "option:json", "note-only"]) expect(app.enabled(id("disabled", name))).toBe(false);
    expect(app.enabled(id("staged-disabled", "change"))).toBe(false);
    await expect(app.press(id("disabled", "option:json"))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, "pick:disabled")).toBe(0);
    expect(app.value(id("disabled", "note"))).toBe(items.find((item) => item.scope === "disabled")!.draft!.note);

    await app.press(id("disabled", "title-toggle"));
    expect(app.shows(id("disabled", "details"))).toBe(true);
  });

  test("sent answers show Sent and no Change", async () => {
    const app = await openUnit(unit, { platform: "linux" });
    for (const scope of ["sent", "sent-note"]) {
      expect(app.count(id(scope, "change"))).toBe(0);
      expect(app.shows(id(scope, "sent-label"))).toBe(true);
    }
    expect(app.texts()).toContain(textOf(reactLight, part("sent-note", "answer-note")));
  });

  test("an option's effect shows above it after the hover delay and closes when the pointer leaves", async () => {
    const app = await openUnit(unit, { platform: "linux", clock: {} });
    await app.hover(full("option:drop"));
    await app.clock?.runFor(299);
    expect(app.shows(tooltip)).toBe(false);
    await app.clock?.runFor(301);
    expect(app.texts()).toContain(effectOf("drop"));
    const anchor = app.layout(full("option:drop"))!;
    const tip = app.layout(tooltip)!;
    expect(anchor.y - (tip.y + tip.height)).toBe(6);

    await app.hover(full("option:ask"));
    await app.clock?.runFor(600);
    expect(app.shows(tooltip)).toBe(false);
  });

  test("Tab to the recommended option shows its effect", async () => {
    const app = await openUnit(unit, { platform: "linux", clock: {} });
    await play(app, { do: "tab-to", target: part("full", "option:keep") });
    await app.clock?.runFor(300);
    expect(app.texts()).toContain(textOf(recommendedFocusTooltipLight, fixture.tooltipId));
  });

  test("a long press shows the effect on a touch screen until 1.6 s after", async () => {
    const app = await openUnit(unit, { platform: "ios", clock: {} });
    await app.dragAndHold(full("option:drop"), { x: 0 }, { hold: 650 });
    expect(app.texts()).toContain(effectOf("drop"));
    await app.drop();
    expect(app.shows(tooltip)).toBe(true);
    expect(probeCount(app, "pick:full")).toBe(0);
    await app.clock?.runFor(1750);
    expect(app.shows(tooltip)).toBe(false);
  });
});
