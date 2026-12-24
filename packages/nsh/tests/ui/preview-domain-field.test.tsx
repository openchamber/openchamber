import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import {
  failingDomain, insecureDomain, invalidDomain, previewDomainFieldStates, retryDomain, savingDomain, updatedDomain,
} from "../../src/ui/preview-domain-field.states";
import interactions from "../../units/preview-domain-field/interactions.json";
import reactDark from "../../units/preview-domain-field/react.dark.layout.json";
import reactLight from "../../units/preview-domain-field/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { heightAroundTexts } from "../helpers/wrapped-text";

const unit = "preview-domain-field";
const empty = `${unit}-empty`;
const label = "Domaine des aperçus";
const selector = (id: string) => `id:${id}`;

async function play(app: App, state: string) {
  const interaction = interactions.find(({ id }) => id === `${unit}-${state}`);
  if (!interaction) throw new Error(`Missing interaction: ${state}`);
  for (const step of interaction.steps) {
    if ("hover" in step && step.hover) await app.hover(selector(step.hover));
    if ("type" in step && step.type) await app.type(selector(step.type), step.text);
    if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
    if ("waitFor" in step && step.waitFor) await app.waitFor(selector(step.waitFor));
  }
}

describe("PreviewDomainField", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`draws all React states with their heights, fills and messages in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      await app.waitFor(selector(empty));
      for (const { id, phase } of previewDomainFieldStates) {
        const ids = [`${id}-frame`, id];
        if (phase === "invalid" || phase === "save-failed-invalid") ids.push(`${id}-invalid`);
        if (phase === "load-failed" || phase === "save-failed" || phase === "save-failed-invalid" || phase === "retrying") ids.push(`${id}-failed`);
        for (const target of ids) {
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === target);
          if (!expected) throw new Error(`Missing React layout for ${target}`);
          // Without fonts a message beside the 32 px button takes other lines than in React, so both frames are compared around it.
          const messages = ids.filter((name) => name !== id && name !== `${id}-frame`);
          const ofReact = (name: string) => react.nodes.find((node: { testID: string | null }) => node.testID === name)?.bounds.height;
          const comparable = (heightOf: (name: string) => number | undefined) => {
            const height = heightOf(target);
            if (messages.includes(target)) return heightAroundTexts(height, [{ height, line: 18 }]);
            if (target === id || messages.length === 0) return height;
            return (height ?? Number.NaN) - Math.max(32, ...messages.map((name) => heightOf(name) ?? Number.NaN));
          };
          expectReactBox({ id: target, height: comparable((name) => app.layout(selector(name))?.height), fill: app.viewStyle(selector(target))?.backgroundColor ?? null }, {
            id: target, height: comparable(ofReact), fill: expected.background,
          });
        }
      }
      for (const node of react.nodes) if (node.text) expect(app.texts()).toContain(node.text);
      expect(app.texts()).toContain(label);
    });

    test(`hover takes React's fill in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      await app.waitFor(selector(empty));
      await play(app, "hovered");
      const expected = react.nodes.find((node: { testID: string | null }) => node.testID === empty);
      if (!expected) throw new Error(`Missing React layout for ${empty}`);
      expectReactBox({ id: empty, hover: app.viewStyle(selector(empty))?.backgroundColor ?? null }, {
        id: empty, hover: expected.states.hover.background,
      });
    });
  }

  test("names every URL textbox and exposes its value and disabled state", async () => {
    const app = await openUnit(unit);
    await app.waitFor(selector(empty));
    for (const { id, phase, storedValue } of previewDomainFieldStates) {
      const disabled = storedValue === undefined || phase === "saving" || phase === "retrying";
      const value = phase === "saving" ? savingDomain
        : phase === "retrying" ? retryDomain
          : phase === "invalid" || phase === "save-failed-invalid" ? invalidDomain : storedValue ?? "";
      expect(app.accessibility(selector(id))).toMatchObject({ role: "textbox", name: label, disabled });
      expect(app.value(selector(id))).toBe(value);
    }
    for (const { id } of previewDomainFieldStates.filter(({ phase, storedValue }) => phase === "saving" || phase === "retrying" || storedValue === undefined)) {
      await expect(app.press(selector(id))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      await expect(app.type(selector(id), "x")).rejects.toMatchObject({ message: `the input \`id:${id}\` is not editable` });
      expect(probeCount(app, `${id}:change:x`)).toBe(0);
      expect(probeCount(app, `${id}:blur:${app.value(selector(id))}`)).toBe(0);
    }
    await play(app, "hovered-disabled");
    // A disabled React input ignores the pointer, so it keeps its resting fill; the capture's forced hover does not apply.
    const saving = reactLight.nodes.find((node: { testID: string | null }) => node.testID === `${unit}-saving`);
    expectReactBox({ id: `${unit}-saving`, fill: app.viewStyle(`id:${unit}-saving`)?.backgroundColor ?? null }, {
      id: `${unit}-saving`, fill: saving?.background,
    });
    expect(app.viewStyle(`id:${unit}-saving`)?.effectiveOpacity).toBe(0.5);
  });

  test("Tab reaches the URL field and Enter saves once through blur", async () => {
    const app = await openUnit(unit);
    await app.waitFor(selector(empty));
    await play(app, "keyboard-focused");
    await app.hover(selector(empty));
    // React's input takes the hover fill only while it has no focus.
    const field = reactLight.nodes.find((node: { testID: string | null }) => node.testID === empty);
    expectReactBox({ id: empty, fill: app.viewStyle(selector(empty))?.backgroundColor ?? null }, { id: empty, fill: field?.background });
    await play(app, "enter-saved");
    expect(app.value(selector(empty))).toBe(updatedDomain);
    expect(probeCount(app, `${empty}:change:${updatedDomain}`)).toBe(1);
    expect(probeCount(app, `${empty}:blur:${updatedDomain}`)).toBe(1);
    expect(probeCount(app, `${empty}:write:${updatedDomain}`)).toBe(1);
  });

  for (const [state, draft] of [["enter-invalid", invalidDomain], ["enter-insecure", insecureDomain]] as const) {
    test(`${state} shows validation without writing`, async () => {
      const app = await openUnit(unit);
      await app.waitFor(selector(empty));
      await play(app, state);
      expect(app.value(selector(empty))).toBe(draft);
      expect(probeCount(app, `${empty}:blur:${draft}`)).toBe(1);
      expect(probeCount(app, `${empty}:write:${draft}`)).toBe(0);
    });
  }

  test("editing an invalid draft clears its validation message", async () => {
    const app = await openUnit(unit);
    await app.waitFor(selector(empty));
    const id = `${unit}-invalid`;
    await play(app, "correcting-invalid");
    expect(app.shows(selector(`${id}-invalid`))).toBe(false);
    expect(app.value(selector(id))).toBe(`${invalidDomain}s`);
    expect(probeCount(app, `${id}:change:${invalidDomain}s`)).toBe(1);
  });

  test("Tab saves the draft on blur and restores the previous value if writing fails", async () => {
    const app = await openUnit(unit);
    await app.waitFor(selector(empty));
    await play(app, "blur-failed");
    expect(app.value(selector(empty))).toBe("");
    expect(app.shows(selector(`${empty}-failed`))).toBe(true);
    expect(probeCount(app, `${empty}:blur:${failingDomain}`)).toBe(1);
    expect(probeCount(app, `${empty}:write:${failingDomain}`)).toBe(1);
  });

  test("caps URL edits at 512 characters and can clear a saved domain", async () => {
    const app = await openUnit(unit);
    await app.waitFor(selector(empty));
    const pasted = `https://${"a".repeat(512)}.example.net`;
    await app.paste(selector(empty), { text: pasted });
    expect(app.value(selector(empty))).toBe(pasted.slice(0, 512));

    const filled = `${unit}-filled`;
    await app.clear(selector(filled));
    await app.submit(selector(filled));
    expect(app.value(selector(filled))).toBe("");
    expect(probeCount(app, `${filled}:write:`)).toBe(1);
  });
});
