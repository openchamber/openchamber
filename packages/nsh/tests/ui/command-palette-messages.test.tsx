import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { AccessibilityNode, App } from "nsh/test";

import { commandPaletteMessagesStates, messageChosenId, messageStateId } from "../../src/ui/command-palette-messages.states";
import theme from "../../theme/themes/openchamber.theme.json";
import interactionSteps from "../../units/command-palette-messages/interactions.json";
import reactDark from "../../units/command-palette-messages/react.dark.layout.json";
import reactLight from "../../units/command-palette-messages/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "command-palette-messages";
const base = `${unit}-message:user:base`;
const archived = `${unit}-message:assistant:archived`;
const empty = `${unit}-message:user:empty`;
const rows = commandPaletteMessagesStates.flatMap((frame) =>
  frame.rows.map((state) => ({ ...state, id: messageStateId(frame, state) })),
);
const keys = new Map([
  ["Tab", "tab"], ["ArrowDown", "down"], ["ArrowUp", "up"],
  ["End", "end"], ["Home", "home"], ["Enter", "return"], ["Escape", "escape"],
]);

type Interaction = {
  id: string;
  from: string;
  steps: readonly { press?: string; hover?: string; key?: string; waitFor?: string }[];
};

const interactions: readonly Interaction[] = interactionSteps;

type ReferenceNode = {
  testID: string;
  bounds: { height: number };
  background: string | null;
  text: string | null;
};

async function play(app: App, interaction: Interaction) {
  await app.waitFor(`id:${interaction.from}`);
  for (const step of interaction.steps) {
    if (step.press) await app.press(`id:${step.press}`);
    if (step.hover) await app.hover(`id:${step.hover}`);
    if (step.key) {
      const key = keys.get(step.key);
      if (!key) throw new Error(`Unknown key ${step.key}`);
      await app.keyboard.press(key);
    }
    if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
  }
}

const normalize = (text: string) => text.replace(/\s+/g, " ").trim();

function descendants(node: AccessibilityNode | null): AccessibilityNode[] {
  return node ? [node, ...node.children.flatMap(descendants)] : [];
}

describe("MessageHitItem", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every message has React's height and fill (${scheme})`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      await app.waitFor(`id:${base}`);
      const nodes: ReferenceNode[] = react.nodes;
      for (const { id } of rows) {
        const expected = nodes.find((node) => node.testID === id);
        if (!expected) throw new Error(`React reference is missing ${id}`);
        expect(app.count(`id:${id}`)).toBe(1);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });

    test(`pointer movement highlights the result without selecting it (${scheme})`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      const hover = interactions.find(({ id }) => id === `${unit}-hover-agent`);
      if (!hover) throw new Error("Missing hover interaction");
      const nodes: ReferenceNode[] = react.nodes;
      const expected = nodes.find((node) => node.testID === base);
      if (!expected?.background) throw new Error("Missing initial selection fill");
      await play(app, hover);
      expectReactBox({ id: archived, fill: app.viewStyle(`id:${archived}`)?.backgroundColor ?? null }, { id: archived, fill: expected.background });
      expect(app.viewStyle(`id:${base}`)?.backgroundColor ?? null).toBe(null);
      for (const { id, hit } of rows) expect(probeCount(app, `${id}:select:${JSON.stringify(hit)}`)).toBe(0);
    });

    test(`the server's matched runs are highlighted inline (${scheme})`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      await app.waitFor(`id:${base}`);
      // The layout capture keeps no fill for a run inside a line, so this is what Chromium computed for React's bg-primary/25.
      const fill = theme.cssVars[scheme]["match-mark"];
      for (const run of ["proxy", "cache"]) {
        expectReactBox({ run, fill: app.spanStyle(`id:${base}-snippet >> text:${run}`).backgroundColor ?? null }, { run, fill });
      }
      expect(app.spanStyle(`id:${base}-snippet >> text:Check the `).backgroundColor ?? null).toBe(null);
    });
  }

  test("shows each result's React text, and omits empty metadata", async () => {
    const app = await openUnit(unit);
    await app.waitFor(`id:${base}`);
    const nodes: ReferenceNode[] = reactLight.nodes;
    const texts = app.texts().map(normalize);
    for (const { id, hit, projectLabel } of rows) {
      const parts = ["title", "date", ...(hit.snippet ? ["snippet"] : []), ...(projectLabel ? ["project"] : []), ...(hit.archived ? ["archived"] : [])];
      for (const part of parts) {
        const node = nodes.find(({ testID }) => testID === `${id}-${part}`);
        if (!node?.text) throw new Error(`React reference is missing ${id}-${part} text`);
        expect(texts).toContain(normalize(node.text));
      }
      for (const part of ["snippet", "project", "archived"]) {
        if (!parts.includes(part)) expect(app.count(`id:${id}-${part}`)).toBe(0);
      }
    }
    expect(texts).toContain("Check the proxy and cache.");
    expect(texts).toContain("Сесія без назви");
    expect(texts).toContain("· Архівовано");
    expect(texts).toContain("·");
  });

  test("options are named by their role and visible metadata, including archived hits", async () => {
    const app = await openUnit(unit);
    await app.waitFor(`id:${base}`);
    const nodes: ReferenceNode[] = reactLight.nodes;
    for (const { id, hit } of rows) {
      const frame = commandPaletteMessagesStates.find((candidate) => candidate.rows.some((row) => row.hit === hit));
      if (!frame) throw new Error(`Missing palette for ${id}`);
      const roleLabel = hit.role === "user" ? "Ваше повідомлення" : "Відповідь агента";
      const parts = ["snippet", "title", "project", "archived", "date"].flatMap((part) =>
        nodes.find(({ testID }) => testID === `${id}-${part}`)?.text ?? [],
      );
      const list = descendants(app.accessibility(`id:${frame.id}-root`));
      const options = list.filter((node) => node.role === "option");
      expect(list.some((node) => node.role === "listbox")).toBe(true);
      expect(options.map(({ name }) => normalize(name))).toContain(normalize([roleLabel, ...parts].join(" ")));
      expect(app.accessibility(`id:${id}-icon`)).toMatchObject({ role: "image", label: roleLabel });
      expect(app.enabled(`id:${id}`)).toBe(true);
    }
  });

  for (const interaction of interactions.filter(({ steps }) => steps.some((step) => step.waitFor))) {
    test(interaction.id, async () => {
      const app = await openUnit(unit);
      await play(app, interaction);
      const marker = interaction.steps.find((step) => step.waitFor)?.waitFor;
      const selected = rows.find(({ id }) => messageChosenId(id) === marker);
      if (!selected && marker !== `${unit}-cancelled`) throw new Error(`Unknown result ${marker}`);
      for (const { id, hit } of rows) {
        expect(probeCount(app, `${id}:select:${JSON.stringify(hit)}`)).toBe(id === selected?.id ? 1 : 0);
      }
      expect(probeCount(app, `${unit}:cancel`)).toBe(selected ? 0 : 1);
      expect(app.count(`id:${selected?.id ?? empty}`)).toBe(0);
    });
  }
});
