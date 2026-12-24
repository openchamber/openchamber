import { describe, expect, test } from "nsh/test";

import { chatEmptyStateRows } from "../../src/ui/chat-empty-state.states";
import reactDark from "../../units/chat-empty-state/react.dark.layout.json";
import reactLight from "../../units/chat-empty-state/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";
import { expectHeightsAndFills } from "../helpers/reference-a";
import type { ReferenceNode } from "../helpers/reference-a";

const unit = "chat-empty-state";
const reference = { light: reactLight, dark: reactDark };
const prompt = "Démarrer une nouvelle discussion";
const failure = "OpenCode n'est pas accessible";
const logo = "Logo OpenChamber";

describe("ChatEmptyState", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`each state has React's height and fill in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      await app.waitUntil(() => app.texts().includes(prompt));

      const ids = chatEmptyStateRows.flatMap((row) => row.flatMap(({ id }) => [id, `${id}-frame`, `${id}-logo`]));
      for (const id of ids) expect(reference[scheme].nodes.some((node: ReferenceNode) => node.testID === id)).toBe(true);
      expectHeightsAndFills(app, reference[scheme], ids);
    });
  }

  test("shows the localized prompt or the initialization failure and its original diagnostic", async () => {
    const app = await openUnit(unit);
    await app.waitUntil(() => app.texts().includes(prompt));
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
    expect(texts.filter((text) => text === prompt)).toHaveLength(2);
    expect(texts.filter((text) => text === failure)).toHaveLength(3);

    for (const { id, props } of chatEmptyStateRows.flat()) {
      expect(app.count(`id:${id}-error-title`)).toBe(props.initError ? 1 : 0);
      expect(app.count(`id:${id}-detail`)).toBe(props.initError?.message ? 1 : 0);
      if (props.initError?.message) expect(texts).toContain(props.initError.message);
    }
  });

  test("uses the theme's custom muted foreground for the prompt", async () => {
    const app = await openUnit(unit);
    const id = "chat-empty-state-theme-prompt";
    const expected = reactLight.nodes.find((node: { testID: string | null }) => node.testID === id);
    expect(expected?.text).toBe(prompt);
    expect(expected?.color).toBe("#806ec8ff");
    await app.waitFor(`id:${id}`);
    expect(app.spanStyle(`id:${id} >> text:${prompt}`).color).toBe(expected?.color);
  });

  test("the faded logo is a localized image and the empty state has no controls", async () => {
    const app = await openUnit(unit);
    await app.waitUntil(() => app.texts().includes(prompt));
    for (const { id } of chatEmptyStateRows.flat()) {
      const image = `id:${id}-logo`;
      expect(app.accessibility(`${image} >> role:image[${logo}]`)?.name).toBe(logo);
      const opacity = app.viewStyle(image)?.opacity ?? Number.NaN;
      expect(Math.abs(opacity - 0.2)).toBeLessThan(0.001);
    }
    expect(app.count("role:button")).toBe(0);
    expect(app.count("role:link")).toBe(0);
  });
});
