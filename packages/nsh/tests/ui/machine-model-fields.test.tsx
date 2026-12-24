import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { MODEL_CAPABILITIES } from "@/components/sections/providers/model-capabilities";

import { PROBE_KEY } from "../../harness/probe";
import { machineModelFieldsStates, machineModelPriceIDs } from "../../src/ui/machine-model-fields.states";
import reactDark from "../../units/machine-model-fields/react.dark.layout.json";
import reactLight from "../../units/machine-model-fields/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import type { ReferenceNode } from "../helpers/reference-a";

const BASE = "machine-model-fields-base";
const CONFIGURED = "machine-model-fields-configured";
const NARROW = "machine-model-fields-narrow";
const RTL = "machine-model-fields-rtl";
const TOOLS_LABEL = "Appels d’outils";
const IMAGE_LABEL = "Modèle de génération d’images";

type Bounds = { x: number; y: number; width: number; height: number };

const GAP = 8;
const OPTION_LINE = 24 + GAP;
const LABEL_LINE = 16.2;

/** Height that comes only from wrapping. The test host has no fonts and its letters are wider, so options and labels take
 * other numbers of lines here than in React. Each line of options still has to break exactly where the next one stops fitting. */
function wrappedHeight(id: string, boundsOf: (target: string) => Bounds | undefined) {
  const bounds = (target: string) => {
    const found = boundsOf(`${id}-${target}`);
    if (!found) throw new Error(`${id}-${target} has no box`);
    return found;
  };
  const label = (target: string, height: number) => {
    const lines = Math.round(height / LABEL_LINE);
    expect({ target, height, wholeLines: lines > 0 && Math.abs(height - lines * LABEL_LINE) < 1 }).toEqual({ target, height, wholeLines: true });
    return (lines - 1) * LABEL_LINE;
  };
  const extra: Record<string, number> = {};
  for (const row of ["tools", "image-generation"]) extra[row] = label(row, bounds(row).height - 4);
  for (const field of [...machineModelPriceIDs, "variants"]) {
    extra[`${field}-row`] = label(field, bounds(field).y - bounds(`${field}-row`).y - GAP);
  }
  for (const direction of ["input", "output"]) {
    const group = bounds(direction);
    const options = MODEL_CAPABILITIES.map((kind) => bounds(`${direction}-${kind}`));
    let lines = 0;
    let used = Infinity;
    const expected = options.map(({ width }) => {
      if (used + GAP + width > group.width) {
        lines += 1;
        used = width;
      } else {
        used += GAP + width;
      }
      return lines;
    });
    const top = options[0]?.y ?? NaN;
    expect({ id, direction, lines: options.map(({ y }) => Math.round((y - top) / OPTION_LINE) + 1) }).toEqual({ id, direction, lines: expected });
    extra[direction] = label(direction, top - group.y - GAP) + (lines - 1) * OPTION_LINE;
  }
  const total = Object.values(extra).reduce((sum, height) => sum + height, 0);
  return (target: string) => (target === id || target === `${id}-frame` ? total : extra[target.slice(id.length + 1)] ?? 0);
}

async function openFields(scheme: "light" | "dark" = "light") {
  const app = await openUnit("machine-model-fields", { colorScheme: scheme });
  await app.waitFor(`text:${TOOLS_LABEL}`);
  return app;
}

function changes(app: App, id: string): unknown[] {
  const prefix = `${id}:value:`;
  return (app.storage()[PROBE_KEY] ?? "").split("\n")
    .filter((name) => name.startsWith(prefix))
    .map((name) => JSON.parse(name.slice(prefix.length)));
}

describe("MachineModelFields", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`draws every state with React's height, fill and text in ${scheme}`, async () => {
      const app = await openFields(scheme);
      const nodes: (ReferenceNode & { text?: string })[] = react.nodes;
      for (const { id } of machineModelFieldsStates) {
        const ids = [
          `${id}-frame`, id, `${id}-tools`, `${id}-tools-checkbox`, `${id}-image-generation`, `${id}-image-generation-checkbox`,
          ...["input", "output"].flatMap((direction) => [
            `${id}-${direction}`,
            ...MODEL_CAPABILITIES.flatMap((kind) => [`${id}-${direction}-${kind}`, `${id}-${direction}-${kind}-checkbox`]),
          ]),
          ...[...machineModelPriceIDs, "variants"].flatMap((field) => [`${id}-${field}-row`, `${id}-${field}`]),
        ];
        const wrapped = wrappedHeight(id, (target) => app.layout(`id:${target}`));
        const reactWrapped = wrappedHeight(id, (target) => nodes.find((node) => node.testID === target)?.bounds);
        for (const target of ids) {
          const expected = nodes.find((node) => node.testID === target);
          expect({ target, inReact: !!expected }).toEqual({ target, inReact: true });
          expectReactBox({ id: expected?.testID, target, height: (app.layout(`id:${target}`)?.height ?? NaN) - wrapped(target), fill: app.viewStyle(`id:${target}`)?.backgroundColor ?? null }, {
            id: expected?.testID, target, height: (expected?.bounds.height ?? NaN) - reactWrapped(target), fill: expected?.background,
          });
        }
      }

      const texts = app.texts().map((text) => text.trim());
      expect(texts).toContain(TOOLS_LABEL);
      expect(texts).toContain(IMAGE_LABEL);
      for (const node of nodes) if (node.text?.trim()) expect(texts).toContain(node.text.trim());
    });

    test(`hovering a price gives it React's hover fill in ${scheme}`, async () => {
      const app = await openFields(scheme);
      const target = `${BASE}-inputPrice`;
      const reference: ReferenceNode | undefined = react.nodes.find((node: ReferenceNode) => node.testID === target);
      expect(reference?.states?.hover?.background).toBeDefined();
      await app.hover(`id:${target}`);
      expectReactBox({ id: target, hover: app.viewStyle(`id:${target}`)?.backgroundColor ?? null }, {
        id: target, hover: reference?.states?.hover?.background,
      });
      expect(probeCount(app, `${BASE}:onChange`)).toBe(0);
    });
  }

  test("exposes the setting buttons, their checkboxes, named capabilities and native field roles", async () => {
    const app = await openFields();
    for (const { id, value } of machineModelFieldsStates) {
      for (const [control, name, checked] of [
        ["tools", TOOLS_LABEL, value.tools ?? true],
        ["image-generation", IMAGE_LABEL, value.type === "image"],
      ] as const) {
        expect(app.accessibility(`id:${id}-${control}`)).toMatchObject({ role: "button", name, pressed: String(checked), disabled: false });
        expect(app.accessibility(`id:${id}-${control}-checkbox`)).toMatchObject({ role: "checkbox", name: "", checked: String(checked), disabled: false });
      }
      for (const direction of ["input", "output"] as const) {
        for (const kind of MODEL_CAPABILITIES) {
          expect(app.accessibility(`id:${id}-${direction}-${kind}-checkbox`)).toMatchObject({
            role: "checkbox", name: kind, checked: String((value[direction] ?? ["text"]).includes(kind)), disabled: false,
          });
        }
      }
      for (const price of machineModelPriceIDs) {
        expect(app.accessibility(`id:${id}-${price}`)).toMatchObject({ role: "spinbutton", name: "", disabled: false });
        expect(app.value(`id:${id}-${price}`)).toBe(value[price] == null ? "" : String(value[price]));
      }
      expect(app.accessibility(`id:${id}-variants`)).toMatchObject({ role: "textbox", name: "", disabled: false });
      expect(app.value(`id:${id}-variants`)).toBe(value.variants?.join(", ") ?? "");
    }
  });

  test("pressing the tools row or image checkbox changes exactly one field once", async () => {
    const app = await openFields();
    await app.press(`id:${BASE}-tools`);
    expect(probeCount(app, `${BASE}:onChange`)).toBe(1);
    expect(changes(app, BASE)).toEqual([{ tools: false }]);
    expect(app.accessibility(`id:${BASE}-tools`)?.pressed).toBe("false");

    await app.press(`id:${CONFIGURED}-image-generation-checkbox`);
    expect(probeCount(app, `${CONFIGURED}:onChange`)).toBe(1);
    const original = machineModelFieldsStates.find(({ id }) => id === CONFIGURED)?.value;
    expect(changes(app, CONFIGURED)).toEqual([{ ...original, type: "chat" }]);
    expect(app.accessibility(`id:${CONFIGURED}-image-generation`)?.pressed).toBe("false");
  });

  test("a label can add an input capability and a direct box press can remove the last output capability", async () => {
    const app = await openFields();
    await app.press(`id:${BASE}-input-image`);
    expect(probeCount(app, `${BASE}:onChange`)).toBe(1);
    await app.press(`id:${BASE}-output-text-checkbox`);
    expect(probeCount(app, `${BASE}:onChange`)).toBe(2);
    expect(changes(app, BASE)).toEqual([
      { input: ["text", "image"] },
      { input: ["text", "image"], output: [] },
    ]);
    expect(app.accessibility(`id:${BASE}-input-image-checkbox`)?.checked).toBe("true");
    expect(app.accessibility(`id:${BASE}-output-text-checkbox`)?.checked).toBe("false");
  });

  test("Tab reaches both levels of a settings row; Enter and Space follow the focused control's activation", async () => {
    const app = await openFields();
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    await app.keyboard.press("tab");
    await app.keyboard.press("space");
    await app.keyboard.press("tab");
    await app.keyboard.press("space");
    await app.keyboard.press("tab");
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    expect(probeCount(app, `${BASE}:onChange`)).toBe(3);
    await app.keyboard.press("space");
    expect(probeCount(app, `${BASE}:onChange`)).toBe(4);
    expect(changes(app, BASE)).toEqual([
      { tools: false },
      { tools: true },
      { tools: true, type: "image" },
      { tools: true, type: "image", input: [] },
    ]);
  });

  test("prices report numbers while editing, step with the arrows and report null when cleared", async () => {
    const app = await openFields();
    await app.type(`id:${BASE}-inputPrice`, "1.25");
    expect(changes(app, BASE).at(-1)).toEqual({ inputPrice: 1.25 });
    await app.keyboard.press("up");
    expect(changes(app, BASE).at(-1)).toEqual({ inputPrice: 2.25 });
    await app.keyboard.press("down");
    expect(changes(app, BASE).at(-1)).toEqual({ inputPrice: 1.25 });
    await app.keyboard.press("tab");
    expect(app.value(`id:${BASE}-inputPrice`)).toBe("1.25");
    await app.clear(`id:${BASE}-inputPrice`);
    expect(changes(app, BASE).at(-1)).toEqual({ inputPrice: null });
    expect(app.value(`id:${BASE}-inputPrice`)).toBe("");

    for (const field of ["outputPrice", "cacheRead", "cacheWrite"] as const) {
      await app.type(`id:${NARROW}-${field}`, "0.5");
      expect(changes(app, NARROW).at(-1)).toMatchObject({ [field]: 0.5 });
    }
    await app.type(`id:${NARROW}-inputPrice`, "0,25");
    expect(changes(app, NARROW).at(-1)).toMatchObject({ inputPrice: 0.25 });
    expect(app.value(`id:${RTL}-inputPrice`)).toBe("-0.5");
  });

  test("variants trim names and discard empty entries while preserving the editing text", async () => {
    const app = await openFields();
    const text = " low, , medium , high ";
    await app.type(`id:${BASE}-variants`, text);
    expect(changes(app, BASE).at(-1)).toEqual({ variants: ["low", "medium", "high"] });
    expect(app.value(`id:${BASE}-variants`)).toBe(text);
    await app.clear(`id:${BASE}-variants`);
    expect(changes(app, BASE).at(-1)).toEqual({ variants: [] });
  });
});
