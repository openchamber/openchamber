import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import {
  multirunAgentSelectorAgents,
  multirunAgentSelectorCatalogStates,
  multirunAgentSelectorStates,
} from "../../src/ui/multirun-agent-selector.states";
import interactions from "../../units/multirun-agent-selector/interactions.json";
import reactDark from "../../units/multirun-agent-selector/react.dark.layout.json";
import reactLight from "../../units/multirun-agent-selector/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactBox, withoutTriggerSheen } from "../helpers/react-box";
import { expectReferenceBoxes, referenceState } from "../helpers/react-reference";
import type { ReferenceDump } from "../helpers/react-reference";

const unit = "multirun-agent-selector";
const base = `${unit}-base`;
const trigger = `id:${base}`;
const build = "Développement";
const plan = "Planification";
const placeholder = "Sélectionnez un agent";
const review = multirunAgentSelectorAgents[2].displayName;
const reference = { light: reactLight, dark: withoutTriggerSheen(reactDark) } as const;

async function openFixture(scheme: "light" | "dark" = "light") {
  const app = await openUnit(unit, { colorScheme: scheme });
  await app.waitUntil(() => app.accessibility(trigger)?.name === build);
  return app;
}

async function play(app: App, interaction: (typeof interactions)[number]) {
  for (const step of interaction.steps) {
    if ("press" in step && step.press) await app.press(`id:${step.press}`);
    if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
    if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
    if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
  }
}

describe("AgentSelector", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`uses React's heights, fills, and disabled opacity in ${scheme}`, async () => {
      const app = await openFixture(scheme);
      const react: ReferenceDump = reference[scheme];
      expectReferenceBoxes(app, react);
      for (const { id } of multirunAgentSelectorStates) {
        expect(react.nodes.some((node) => node.testID === id)).toBe(true);
        expect(app.count(`id:${id}`)).toBe(1);
      }
    });
  }

  test("shows React's text, including translated built-ins and long custom labels", async () => {
    const app = await openFixture();
    const texts = app.texts();
    const nodes: { text?: string | null }[] = reactLight.nodes;
    for (const node of nodes) if (node.text) expect(texts).toContain(node.text.trim());
    for (const text of [build, plan, review, placeholder, "retired-agent"]) expect(texts).toContain(text);
  });

  test("names the trigger from its visible value and preserves a valid selection over the configured default", async () => {
    const app = await openFixture();
    for (const [state, label] of [
      ["base", build],
      ["disabled", plan],
      ["placeholder", placeholder],
      ["unavailable", "retired-agent"],
      ["default", plan],
      ["long", review],
      ["narrow", review],
      ["rtl", plan],
    ]) {
      expect(app.accessibility(`id:${unit}-${state}`)).toMatchObject({ role: "combobox", name: label });
    }
    expect(probeCount(app, `${base}:change:plan`)).toBe(0);
    expect(probeCount(app, `${unit}-default:change:plan`)).toBe(1);
    expect(probeCount(app, `${unit}-padded:change:plan`)).toBe(0);
    expect(probeCount(app, `${unit}-padded:change:build`)).toBe(0);
    expect(probeCount(app, "load-agents")).toBe(0);
  });

  test("falls back to the first selectable agent when the saved selection and default are subagents", async () => {
    const { id } = multirunAgentSelectorCatalogStates.fallback;
    const app = await openUnit(id);
    await app.waitUntil(() => app.accessibility(`id:${id}`)?.name === build);
    expect(probeCount(app, `${id}:change:build`)).toBe(1);
    expect(probeCount(app, `${id}:change:delegate`)).toBe(0);
    expect(probeCount(app, "load-agents")).toBe(0);
  });

  for (const scenario of ["empty", "loading", "error"] as const) {
    test(`requests an empty catalog once and keeps its placeholder while ${scenario}`, async () => {
      const { id } = multirunAgentSelectorCatalogStates[scenario];
      const app = await openUnit(id);
      await app.waitUntil(() => probeCount(app, "load-agents") === 1);
      await app.waitUntil(() => app.accessibility(`id:${id}`)?.name === placeholder);
      expect(app.accessibility(`id:${id}`)).toMatchObject({ role: "combobox", disabled: false });
      expect(probeCount(app, `${id}:change:plan`)).toBe(0);
      expect(probeCount(app, `${id}:change:build`)).toBe(0);
    });
  }

  test("disabled triggers cannot open and never replace their values", async () => {
    const app = await openFixture();
    for (const state of ["disabled", "placeholder", "unavailable"]) {
      const id = `${unit}-${state}`;
      await expect(app.press(`id:${id}`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expect(app.accessibility(`id:${id}`)).toMatchObject({ disabled: true, expanded: false });
      expect(probeCount(app, `${id}:change:plan`)).toBe(0);
      expect(probeCount(app, `${id}:change:build`)).toBe(0);
    }
  });

  test("a loaded subagent-only catalog offers no selectable agent and does not refetch", async () => {
    const { id } = multirunAgentSelectorCatalogStates["subagents-only"];
    const app = await openUnit(id);
    await app.waitUntil(() => app.accessibility(`id:${id}`)?.name === placeholder);
    await app.press(`id:${id}`);
    expect(app.count("role:option")).toBe(0);
    expect(probeCount(app, "load-agents")).toBe(0);
    expect(probeCount(app, `${id}:change:delegate`)).toBe(0);
  });

  for (const interaction of interactions) {
    const scenario = interaction.id.slice(unit.length + 1);
    test(scenario, async () => {
      const app = await openFixture();
      const source = `id:${interaction.from}`;
      await play(app, interaction);
      switch (scenario) {
        case "trigger-hover":
          expectReactBox({ id: source, hover: app.viewStyle(source)?.backgroundColor ?? null }, {
            id: source, hover: referenceState(reference.light, base, "hover"),
          });
          break;
        case "trigger-focus":
          await app.keyboard.press("enter");
          expect(app.accessibility(source)?.expanded).toBe(true);
          break;
        case "open":
        case "rtl-open": {
          expect(app.accessibility(source)?.expanded).toBe(true);
          for (const title of [build, plan, review]) {
            expect(app.accessibility(`role:option[${title}]`)).toMatchObject({
              role: "option", name: title, selected: title === (scenario === "open" ? build : plan),
            });
          }
          expect(app.count(`id:${interaction.from}-item-delegate`)).toBe(0);
          expect(app.count(`id:${interaction.from}-item-internal`)).toBe(0);
          break;
        }
        case "option-hover":
        case "key-highlight":
          expect(app.accessibility(source)?.expanded).toBe(true);
          expect(app.viewStyle(`id:${base}-item-plan`)?.backgroundColor ?? null).not.toBeNull();
          expect(probeCount(app, `${base}:change:plan`)).toBe(0);
          break;
        case "picked":
        case "key-picked":
          await app.waitUntil(() => probeCount(app, `${base}:change:plan`) === 1);
          expect(app.accessibility(source)).toMatchObject({ expanded: false, name: plan });
          expect(probeCount(app, `${base}:change:review`)).toBe(0);
          break;
        case "dismissed":
          expect(app.accessibility(source)).toMatchObject({ expanded: false, name: build });
          expect(probeCount(app, `${base}:change:plan`)).toBe(0);
          await app.keyboard.press("enter");
          expect(app.accessibility(source)?.expanded).toBe(true);
          break;
      }
    });
  }
});
