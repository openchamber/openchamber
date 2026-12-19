import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { fixtureDirectory, referenceLinkChipButtonStates } from "../../src/ui/reference-link-chip-button.states";
import interactions from "../../units/reference-link-chip-button/interactions.json";
import reactDark from "../../units/reference-link-chip-button/react.dark.layout.json";
import reactLight from "../../units/reference-link-chip-button/react.light.layout.json";
import { headless, openUnit, probeCount } from "../helpers/open-unit";

const unit = "reference-link-chip-button";
const base = referenceLinkChipButtonStates[0];
const opened = `id:${unit}-opened`;

function call(id: string, url: string, modifiers = "0000") {
  return `${id}:${url}:${fixtureDirectory}:${modifiers}`;
}

function premultipliedColor(hex: string | null) {
  if (!hex) return null;
  const alpha = Number.parseInt(hex.slice(7, 9) || "ff", 16);
  return [alpha, ...[1, 3, 5].map((start) => (
    Math.round(Number.parseInt(hex.slice(start, start + 2), 16) * alpha / 255)
  ))];
}

describe("ReferenceLinkChipButton", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every chip has React's height, fill and text (${scheme})`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const { id, props: { chip } } of referenceLinkChipButtonStates) {
        const node = react.nodes.find((candidate: { testID: string | null }) => candidate.testID === id);
        const layout = app.layout(`id:${id}`);
        if (!node || !layout) throw new Error(`Missing reference or NSH layout for ${id}`);
        expectReactBox({ id: node?.testID, height: layout.height }, { id: node?.testID, height: node.bounds.height });
        expect(premultipliedColor(app.viewStyle(`id:${id}`)?.backgroundColor ?? null)).toEqual(
          premultipliedColor(node.background),
        );
        if (chip.label) expect(app.count(`id:${id} >> text:${chip.label}`)).toBe(1);
      }
      for (const node of react.nodes) if (node.text) expect(app.texts()).toContain(node.text);
    });
  }

  test("uses each complete label as a button name, with the title as a fallback", async () => {
    const app = await openUnit(unit);
    for (const { id, props: { chip }, disabled } of referenceLinkChipButtonStates) {
      expect(app.accessibility(`id:${id}`)).toMatchObject({ role: "button", name: chip.label || chip.title });
      expect(app.enabled(`id:${id}`)).toBe(!disabled);
    }
  });

  test("presses deliver the exact URL and directory once; a disabled frame blocks its chip", async () => {
    const app = await openUnit(unit);
    for (const { id, props, disabled, external } of referenceLinkChipButtonStates) {
      if (disabled) {
        await expect(app.press(`id:${id}`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
        expect(probeCount(app, call(id, props.url))).toBe(0);
      } else {
        await app.press(`id:${id}`);
        expect(probeCount(app, call(id, props.url))).toBe(external ? 0 : 1);
      }
    }
    expect(app.openedUrls()).toEqual(["https://example.com/checklist"]);
    expect(probeCount(app, "parent")).toBe(0);
  });

  test("forwards the modifier keys on a modified press", async () => {
    const app = await openUnit(unit, { platform: "linux" });
    if (!headless(app)) return;
    await app.keyboard.down("ctrl+alt+shift");
    await app.press(`id:${base.id}`);
    await app.keyboard.up("ctrl+alt+shift");
    expect(probeCount(app, call(base.id, base.props.url, "0111"))).toBe(1);
    expect(probeCount(app, call(base.id, base.props.url))).toBe(0);
    expect(probeCount(app, "parent")).toBe(0);
  });

  for (const { id, steps } of interactions) {
    test(id, async () => {
      const app = await openUnit(unit, { platform: "linux", clock: {} });
      expect(app.shows(opened)).toBe(false);
      for (const step of steps) {
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("hover" in step) {
          const state = referenceLinkChipButtonStates.find(({ id }) => id === step.hover);
          if (!state) throw new Error(`Missing state for ${step.hover}`);
          const title = `text:${state.props.chip.title}`;
          expect(app.shows(title)).toBe(false);
          await app.hover(`id:${step.hover}`);
          await app.waitFor(title);
          await app.hover(`id:${unit}-no-title`);
          await app.waitFor(title, { state: "gone" });
        }
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
        if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
      }
      expect(probeCount(app, call(base.id, base.props.url))).toBe(steps.some((step) => "waitFor" in step && step.waitFor) ? 1 : 0);
      expect(probeCount(app, "parent")).toBe(0);
    });
  }
});
