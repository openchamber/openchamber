import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { diffFindBarStates } from "../../src/ui/diff-find-bar.states";
import interactions from "../../units/diff-find-bar/interactions.json";
import reactDark from "../../units/diff-find-bar/react.dark.layout.json";
import reactLight from "../../units/diff-find-bar/react.light.layout.json";
import { headless, openUnit, probeCount } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";

const state = (name: string) => `diff-find-bar-${name}`;
const part = (name: string, suffix: string) => `id:${state(name)}-${suffix}`;
const english = () => openUnit("diff-find-bar", {}, { locale: "en" });

type InteractionStep =
  | { press: string }
  | { hover: string }
  | { focus: string }
  | { key: string }
  | { type: string; text: string }
  | { waitFor: string };

async function play(app: App, steps: readonly InteractionStep[]) {
  for (const step of steps) {
    if ("press" in step) await app.press(`id:${step.press}`);
    else if ("hover" in step) await app.hover(`id:${step.hover}`);
    else if ("focus" in step) await app.type(`id:${step.focus}`, "");
    else if ("key" in step) await app.keyboard.press(step.key.toLowerCase());
    else if ("type" in step) await app.type(`id:${step.type}`, step.text);
    else await app.waitFor(`id:${step.waitFor}`);
  }
}

const results = new Map<string, { call: string; count?: string }>([
  ["previous-press", { call: "previous", count: "2/5" }],
  ["next-press", { call: "next", count: "4/5" }],
  ["close-press", { call: "close" }],
  ["input-change", { call: "query:x", count: "No matches" }],
  ["input-next", { call: "next", count: "4/5" }],
  ["input-previous", { call: "previous", count: "2/5" }],
  ["input-close", { call: "close" }],
  ["keyboard-previous", { call: "previous", count: "2/5" }],
  ["keyboard-next", { call: "next", count: "4/5" }],
  ["keyboard-skips-disabled", { call: "close" }],
]);

const tooltipLabels = new Map([
  ["previous-tooltip", "Previous match"],
  ["next-tooltip", "Next match"],
  ["close-tooltip", "Close search"],
  ["disabled-tooltip", "Next match"],
]);

describe("DiffFindBar", () => {
  for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`draws every state with React's height, fill and text in ${scheme}`, async () => {
      const app = await openUnit("diff-find-bar", { colorScheme: scheme });
      await app.waitFor(part("empty", "input"));
      for (const { id, props } of diffFindBarStates) {
        expect(reference.nodes.some((node: { testID: string }) => node.testID === id)).toBe(true);
        expect(app.count(`id:${id}`)).toBe(1);
        expect(app.value(`id:${id}-input`)).toBe(props.query);
      }
      const emptyCounts = reference.nodes
        .filter(({ testID, bounds }) => testID.endsWith("-count") && bounds.height === 0)
        .map(({ testID }) => testID);
      expectReferenceBoxes(app, reference, emptyCounts);
      for (const id of emptyCounts) {
        expect(app.layout(`id:${id}`)?.height).toBe(1);
        expect(app.viewStyle(`id:${id}`)?.backgroundColor ?? null).toBeNull();
      }
      const texts = app.texts();
      for (const node of reference.nodes) if (node.text) expect(texts).toContain(node.text);
      expect(app.accessibility(part("empty", "input"))?.name).toBe("Rechercher dans les modifications");
      expect(app.count(`${part("no-matches", "count")} >> text:Aucune correspondance`)).toBe(1);
    });
  }

  test("announces the one-based match position, growth and final total", async () => {
    const app = await english();
    expect(app.count(`${part("matches", "count")} >> text:3/5`)).toBe(1);
    expect(app.accessibility(part("matches", "count"))?.name).toBe("3 of 5");
    expect(app.count(`${part("growing", "count")} >> text:1/2+`)).toBe(1);
    expect(app.accessibility(part("growing", "count"))?.name).toBe("1 of 2, Still reading files…");
    expect(app.count(`${part("finished", "count")} >> text:1/2`)).toBe(1);
    expect(app.count(`${part("finished", "count")} >> text:1/2+`)).toBe(0);
    expect(app.accessibility(part("finished", "count"))?.name).toBe("1 of 2");
  });

  test("distinguishes an empty query, a pending search and no matches", async () => {
    const app = await english();
    for (const name of ["empty", "whitespace", "reading"]) {
      expect(app.count(`${part(name, "count")} >> text:No matches`)).toBe(0);
      expect(app.count(`${part(name, "count")} >> text:0/0`)).toBe(0);
    }
    expect(app.accessibility(part("reading", "count"))?.name).toBe("Still reading files…");
    expect(app.count(`${part("no-matches", "count")} >> text:No matches`)).toBe(1);
    expect(app.accessibility(part("no-matches", "count"))?.name).toBe("No matches");
    expect(app.accessibility(part("failed", "warning"))?.name).toBe("Files that couldn't be searched: 3");
    expect(app.count(part("finished", "warning"))).toBe(0);
  });

  test("names every control and disables only navigation with no matches", async () => {
    const app = await english();
    expect(app.accessibility(part("matches", "input"))).toMatchObject({ name: "Find in changes", disabled: false });
    expect(app.value(part("matches", "input"))).not.toBeNull();
    for (const [action, label] of [["previous", "Previous match"], ["next", "Next match"], ["close", "Close search"]]) {
      expect(app.accessibility(part("matches", action))).toMatchObject({ role: "button", name: label, disabled: false });
      expect(app.accessibility(part("no-matches", action))).toMatchObject({ role: "button", name: label, disabled: action !== "close" });
    }
    for (const action of ["previous", "next"]) {
      await expect(app.press(part("no-matches", action))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expect(probeCount(app, `${state("no-matches")}:${action}`)).toBe(0);
    }
  });

  test("the empty field takes focus on mount and handles Enter and Shift+Enter with no matches", async () => {
    const app = await english();
    await app.keyboard.press("enter");
    await app.keyboard.press("shift+enter");
    expect(app.storage()[PROBE_KEY]?.split("\n")).toEqual([`${state("empty")}:next`, `${state("empty")}:previous`]);
    await app.keyboard.press("escape");
    expect(probeCount(app, `${state("empty")}:close`)).toBe(1);
    expect(app.count(`id:${state("empty")}`)).toBe(0);
  });

  test("lets the input method handle navigation keys during composition", async () => {
    const app = await english();
    if (!headless(app)) return;
    await app.compose(part("empty", "input"), "k");
    await app.keyboard.press("enter");
    expect(probeCount(app, `${state("empty")}:next`)).toBe(0);
    expect(app.count(`id:${state("empty")}`)).toBe(1);
  });

  test("opens the tooltip after the hover delay and dismisses it on press", async () => {
    const app = await openUnit("diff-find-bar", { clock: {} }, { locale: "en" });
    const next = part("matches", "next");
    const tooltip = part("matches", "next-tooltip");
    await app.hover(next);
    await app.clock?.runFor(500);
    expect(app.shows(tooltip)).toBe(false);
    await app.waitFor(tooltip);
    await app.press(next);
    await app.waitFor(tooltip, { state: "gone" });
    expect(probeCount(app, `${state("matches")}:next`)).toBe(1);
  });

  test("mirrors the control order and the overlay's inline anchor", async () => {
    const app = await english();
    const x = (selector: string) => app.layout(selector)?.x ?? Number.NaN;
    expect(x(part("matches", "input"))).toBeLessThan(x(part("matches", "close")));
    expect(x(part("rtl", "input"))).toBeGreaterThan(x(part("rtl", "close")));
    expect(x(`id:${state("rtl")}`) - x(part("rtl", "frame"))).toBe(12);
  });

  for (const interaction of interactions) {
    test(`plays ${interaction.id}`, async () => {
      const app = await english();
      await play(app, interaction.steps);
      const result = results.get(interaction.id);
      if (result) {
        const call = `${interaction.from}:${result.call}`;
        expect(probeCount(app, call)).toBe(1);
        expect(app.storage()[PROBE_KEY]).toBe(call);
        if (result.count) expect(app.count(`id:${interaction.from}-count >> text:${result.count}`)).toBe(1);
        if (result.call === "close") expect(app.count(`id:${interaction.from}`)).toBe(0);
        if (result.call === "query:x") expect(app.value(`id:${interaction.from}-input`)).toBe("x");
        return;
      }
      const tooltip = tooltipLabels.get(interaction.id);
      if (tooltip) {
        expect(app.texts()).toContain(tooltip);
        expect(app.storage()[PROBE_KEY]).toBeUndefined();
      } else if (interaction.id === "keyboard-focus-fill") {
        await app.keyboard.press("enter");
        expect(app.storage()[PROBE_KEY]).toBe(`${interaction.from}:previous`);
      } else {
        expect(interaction.id).toBe("refocus-and-select");
        expect(app.value(part("refocus", "input"))).toBe("needle");
        await app.keyboard.press("enter");
        expect(probeCount(app, `${interaction.from}:next`)).toBe(1);
        if (!headless(app)) {
          await app.paste(part("refocus", "input"), { text: "replacement" });
          expect(app.value(part("refocus", "input"))).toBe("replacement");
          expect(probeCount(app, `${interaction.from}:query:replacement`)).toBe(1);
        }
      }
    });
  }
});
