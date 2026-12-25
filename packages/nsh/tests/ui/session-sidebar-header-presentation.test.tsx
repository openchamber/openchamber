import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { ARABIC_SECTION_LABEL, HEADER_UNIT, LONG_SECTION_LABEL, sessionSidebarHeaderPresentationStates } from "../../src/ui/session-sidebar-header-presentation.states";
import interactions from "../../units/session-sidebar-header-presentation/interactions.json";
import reactDark from "../../units/session-sidebar-header-presentation/react.dark.layout.json";
import reactLight from "../../units/session-sidebar-header-presentation/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const id = (name: string) => `id:${HEADER_UNIT}-${name}`;
type ReferenceNode = {
  testID: string;
  bounds: { height: number };
  background: string | null;
  effectiveOpacity: number;
  text: string | null;
};

describe("Session sidebar header presentation", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every frame and its controls match React's height, fill and opacity (${scheme})`, async () => {
      const app = await openUnit(HEADER_UNIT, { colorScheme: scheme });
      const nodes: readonly ReferenceNode[] = react.nodes;
      for (const state of sessionSidebarHeaderPresentationStates) {
        const required = [`${state.id}-frame`, state.id];
        if (state.kind !== "date") {
          required.push(`${state.id}-toggle`, `${state.id}-chevron`);
          if (state.props.preview) required.push(`${state.id}-preview`);
          if (state.kind === "activity" ? state.props.loading : false) required.push(`${state.id}-loading`);
          if (state.kind === "caption" ? state.props.addsProjects : ["chats", "timeline"].includes(state.props.activityKey)) {
            required.push(`${state.id}-action`);
          }
        }
        for (const testID of required) {
          const reference = nodes.find((node) => node.testID === testID);
          expect(reference).toBeDefined();
          expectReactBox({
            testID,
            height: app.layout(`id:${testID}`)?.height,
            fill: app.viewStyle(`id:${testID}`)?.backgroundColor ?? null,
            opacity: app.viewStyle(`id:${testID}`)?.effectiveOpacity,
          }, {
            testID,
            height: reference?.bounds.height,
            fill: reference?.background,
            opacity: reference?.effectiveOpacity,
          });
        }
      }
    });
  }

  test("shows React's text and formats timeline headings with the calendar day and locale", async () => {
    const app = await openUnit(HEADER_UNIT);
    const texts = app.texts();
    const nodes: readonly ReferenceNode[] = reactLight.nodes;
    const drawnText = nodes.flatMap((node) => node.text ? [node.text] : []);
    expect(drawnText.length).toBeGreaterThan(0);
    for (const text of drawnText) expect(texts).toContain(text);
    for (const [state, text] of [
      ["date-empty", "No sessions yet"],
      ["date-today", "Today"],
      ["date-yesterday", "Yesterday"],
      ["date-this-year", "Mar 8"],
      ["date-last-year", "Dec 31, 2025"],
      ["date-translated", "3. März"],
      ["narrow-toggle", LONG_SECTION_LABEL],
      ["rtl-toggle", ARABIC_SECTION_LABEL],
    ]) {
      expect(app.count(`${id(state)} >> text:${text}`)).toBe(1);
    }
    expect(app.accessibility(id("date-today"))?.role ?? null).toBeNull();
  });

  test("disclosures, actions and the loading indicator have the names and roles React announces", async () => {
    const app = await openUnit(HEADER_UNIT);
    for (const [state, name, expanded] of [
      ["chats", "Chats", true],
      ["pages-collapsed", "Expand Pages", false],
      ["pages-expanded", "Collapse Pages", true],
      ["pinned", "Pinned", false],
      ["projects", "Projects", true],
      ["caption", "Projects", true],
      ["caption-add", "Projects", true],
    ] as const) {
      expect(app.accessibility(id(`${state}-toggle`))).toMatchObject({ role: "button", name, expanded, disabled: false });
    }
    for (const state of ["always", "work", "narrow", "unnamed", "rtl"]) {
      expect(app.accessibility(id(`${state}-toggle`))?.role).toBe("button");
    }
    expect(app.accessibility(id("always-toggle"))?.name).toContain("Chats");
    expect(app.accessibility(id("work-toggle"))?.name).toBe("In work");
    expect(app.accessibility(id("narrow-toggle"))?.name).toContain(LONG_SECTION_LABEL);
    expect(app.accessibility(id("unnamed-toggle"))?.name).toBe("");
    expect(app.accessibility(id("rtl-toggle"))?.name).toContain(ARABIC_SECTION_LABEL);
    for (const state of ["chats", "always", "projects", "caption-add", "rtl"]) {
      const name = state === "chats" || state === "always" ? "New session" : "Add project";
      expect(app.accessibility(id(`${state}-action`))).toMatchObject({ role: "button", name, disabled: false });
    }
    expect(app.accessibility(id("always-loading"))).toMatchObject({ role: "image", name: "Loading sessions…" });
  });

  for (const scenario of interactions) {
    test(scenario.id, async () => {
      const state = scenario.from.slice(HEADER_UNIT.length + 1);
      const action = id(`${state}-action`);
      const toggle = id(`${state}-toggle`);
      const chevron = id(`${state}-chevron`);
      const app = await openUnit(HEADER_UNIT, { clock: {} }, { state });
      const initialExpanded = app.accessibility(toggle)?.expanded;
      if (state === "chats") {
        expect(app.viewStyle(action)?.effectiveOpacity).toBe(0);
        expect(app.viewStyle(chevron)?.effectiveOpacity).toBe(0);
      }
      for (const step of scenario.steps) {
        if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
        if ("focus" in step && step.focus) {
          expect(`id:${step.focus}`).toBe(toggle);
          await app.keyboard.press("tab");
        }
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
        if ("waitFor" in step && step.waitFor) {
          await app.waitFor(`id:${step.waitFor}`);
          if (state === "caption-add") {
            expect(app.texts()).toContain("Add project");
            expect(app.texts()).toContain("F8");
          }
        }
      }

      const outcome = scenario.id.slice(HEADER_UNIT.length + 1);
      const toggled = outcome === "pages-keyboard" || outcome === "caption-press";
      expect(app.accessibility(toggle)?.expanded).toBe(toggled ? !initialExpanded : initialExpanded);
      expect(probeCount(app, `toggle:${scenario.from}`)).toBe(toggled ? 1 : 0);
      expect(probeCount(app, `chat:${scenario.from}`)).toBe(outcome.startsWith("new-chat-") ? 1 : 0);
      expect(probeCount(app, `project:${scenario.from}`)).toBe(outcome === "project-press" || outcome === "caption-project-keyboard" ? 1 : 0);

      if (outcome === "chats-hover" || outcome === "chats-focus") {
        expect(app.viewStyle(action)?.effectiveOpacity).toBe(1);
        expect(app.viewStyle(chevron)?.effectiveOpacity).toBe(1);
      }
      if (outcome === "chats-focus") expect(app.viewStyle(toggle)?.backgroundColor).toBeTruthy();
      if (outcome === "pages-expand-tooltip") expect(app.texts()).toContain("Expand Pages");
      if (outcome === "pages-collapse-tooltip") expect(app.texts()).toContain("Collapse Pages");
      if (outcome === "pages-keyboard") expect(app.accessibility(toggle)?.name).toBe("Collapse Pages");
      if (outcome === "pages-escape") await app.waitUntil(() => !app.shows(id(`${state}-tooltip`)));
      if (outcome === "project-tooltip" || outcome === "caption-rtl-focus") {
        expect(app.texts()).toContain("Add project");
        expect(app.texts()).not.toContain("F8");
      }
      if (outcome === "caption-project-keyboard") await app.waitUntil(() => !app.shows(id(`${state}-action-tooltip`)));
    });
  }

  test("the hidden New session button takes a press without a hover first and leaves the section open", async () => {
    const app = await openUnit(HEADER_UNIT, { clock: {} }, { state: "chats" });
    expect(app.viewStyle(id("chats-action"))?.effectiveOpacity).toBe(0);
    await app.press(id("chats-action"));
    expect(probeCount(app, `chat:${HEADER_UNIT}-chats`)).toBe(1);
    expect(probeCount(app, `toggle:${HEADER_UNIT}-chats`)).toBe(0);
  });

  test("touch hold opens the Pages tooltip without toggling and it closes after release", async () => {
    const app = await openUnit(HEADER_UNIT, { platform: "ios", clock: {} }, { state: "pages-collapsed" });
    const selector = id("pages-collapsed-tooltip");
    await app.touch([{ id: 1, actions: [{ type: "down", target: id("pages-collapsed-toggle") }, { type: "pause", duration: 620 }] }]);
    await app.waitFor(selector);
    expect(app.texts()).toContain("Expand Pages");
    await app.touch([{ id: 1, actions: [{ type: "up" }] }]);
    expect(app.accessibility(id("pages-collapsed-toggle"))?.expanded).toBe(false);
    expect(probeCount(app, `toggle:${HEADER_UNIT}-pages-collapsed`)).toBe(0);
    await app.clock?.runFor(1800);
    expect(app.shows(selector)).toBe(false);
  });
});
