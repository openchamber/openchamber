import { describe, expect, test } from "nsh/test";

import { pullStackRowsStates } from "../../src/ui/pull-stack-rows.states";
import interactions from "../../units/pull-stack-rows/interactions.json";
import reactDark from "../../units/pull-stack-rows/react.dark.layout.json";
import reactLight from "../../units/pull-stack-rows/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHeightsAndFills } from "../helpers/reference-a";

type ReactNode = {
  testID: string;
  text: string | null;
  color: string;
  states?: { hover?: { color: string } };
};

const unit = "pull-stack-rows";
const base = `${unit}-base`;
const openIDs = pullStackRowsStates.flatMap(({ id, interactive, props }) =>
  interactive ? props.stack.layers.filter((layer) => layer.number !== props.current).map((layer) => `${id}:open:${layer.number}`) : [],
);

describe("PullStackRows", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state has React's rows, heights, fills and text (${scheme})`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const { id, props } of pullStackRowsStates) {
        const ids = [id, `${id}-frame`, `${id}-trunk`, ...props.stack.layers.map(({ number }) => `${id}-${number}`)];
        for (const part of ids) {
          expect(react.nodes.some((node: ReactNode) => node.testID === part)).toBe(true);
          expect(app.count(`id:${part}`)).toBe(1);
        }
        expectHeightsAndFills(app, react, ids);

        let previousY = -1;
        for (const number of [...props.stack.layers].reverse().map((layer) => layer.number)) {
          const y = app.layout(`id:${id}-${number}`)?.y ?? -1;
          expect(y).toBeGreaterThan(previousY);
          previousY = y;
        }
        expect(app.layout(`id:${id}-trunk`)?.y).toBeGreaterThan(previousY);
      }
      const texts = app.texts();
      for (const node of react.nodes) if (node.text) expect(texts).toContain(node.text);
    });
  }

  test("names every button, while the current row and read-only rows remain static", async () => {
    const app = await openUnit(unit);
    for (const { id, interactive, props } of pullStackRowsStates) {
      expect(app.accessibility(`id:${id}`)?.role).toBe("list");
      for (const layer of props.stack.layers) {
        expect(app.accessibility(`id:${id}-${layer.number}`)).toMatchObject({
          role: interactive && layer.number !== props.current ? "button" : "group",
          name: `${props.numberLabel(layer.number)} ${layer.title}`,
          disabled: false,
        });
      }
      expect(app.accessibility(`id:${id}-trunk`)).toMatchObject({
        role: "group",
        name: props.stack.base,
        description: "The branch the stack lands on",
      });
    }
  });

  test("each clickable layer opens that layer once", async () => {
    const app = await openUnit(unit);
    for (const { id, interactive, props } of pullStackRowsStates) {
      if (!interactive) continue;
      for (const layer of props.stack.layers) {
        if (layer.number === props.current) continue;
        await app.press(`id:${id}-${layer.number}`);
        await app.waitFor(`id:${id}-opened-${layer.number}`);
        expect(app.accessibility(`id:${id}-opened-${layer.number}`)?.name).toBe(layer.title);
        expect(probeCount(app, `${id}:exact-layer:${layer.number}`)).toBe(1);
      }
    }
    for (const name of openIDs) expect(probeCount(app, name)).toBe(1);
    expect(probeCount(app, `${base}:open:104`)).toBe(0);
    expect(probeCount(app, `${unit}-read-only:open:105`)).toBe(0);
  });

  for (const scenario of interactions) {
    test(scenario.id, async () => {
      const app = await openUnit(unit, {}, { state: scenario.from });
      let opened: string | undefined;
      for (const step of scenario.steps) {
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("hover" in step) {
          const { hover } = step;
          await app.hover(`id:${hover}`);
          const row: ReactNode | undefined = reactLight.nodes.find((node: ReactNode) => node.testID === hover);
          const number: ReactNode | undefined = reactLight.nodes.find((node: ReactNode) => node.testID === `${hover}-number`);
          const title: ReactNode | undefined = reactLight.nodes.find((node: ReactNode) => node.testID === `${hover}-title`);
          if (!row?.states?.hover || !title?.text || !number?.text) throw new Error(`React did not capture ${hover}`);
          expect(app.spanStyle(`id:${hover}-title >> text:${title.text}`).color).toBe(row.states.hover.color);
          expect(app.spanStyle(`id:${hover}-number >> text:${number.text}`).color).toBe(number.color);
        }
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
        if ("waitFor" in step && step.waitFor) {
          await app.waitFor(`id:${step.waitFor}`);
          opened = step.waitFor.replace("-opened-", ":open:");
        }
      }
      for (const name of openIDs) expect(probeCount(app, name)).toBe(name === opened ? 1 : 0);
      if (scenario.from === `${unit}-current-changes`) {
        expect(app.accessibility(`id:${base}-105`)?.role).toBe("group");
        expect(app.accessibility(`id:${base}-104`)?.role).toBe("button");
        expect(probeCount(app, `${base}:open:104`)).toBe(1);
      } else {
        expect(probeCount(app, `${base}:open:104`)).toBe(0);
      }
    });
  }
});
