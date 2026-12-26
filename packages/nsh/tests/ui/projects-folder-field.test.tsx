import { expectReactBox } from "../helpers/react-box";
import { expectReactHeightAroundLines } from "../helpers/wrapped-text";
import { describe, expect, test } from "nsh/test";
import type { AccessibilityNode, App } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { projectsFolderFieldStates } from "../../src/ui/projects-folder-field.states";
import interactions from "../../units/projects-folder-field/interactions.json";
import reactDark from "../../units/projects-folder-field/react.dark.layout.json";
import reactLight from "../../units/projects-folder-field/react.light.layout.json";
import { infoHintID } from "../helpers/info-hint";
import { openUnit, probeCount } from "../helpers/open-unit";

const label = "Où les autres machines clonent les projets";
const infoLabel = "Plus d’informations";
const loadError = "Impossible de lire le dossier des projets tenus prêts.";
const help = "Quand un autre OpenChamber tient un projet prêt sur cet ordinateur, le projet est cloné dans ce dossier. Vide signifie ~/projects.";
const base = "projects-folder-field-base";
const empty = "projects-folder-field-empty";
const baseHint = `id:${base}-info-trigger`;
const basePopup = `id:${base}-info-popup`;
const emptyInput = `id:${empty}-input`;

async function openField(colorScheme: "light" | "dark" = "light") {
  const app = await openUnit("projects-folder-field", { colorScheme });
  await app.waitFor("id:projects-folder-field-loading-input");
  return app;
}

async function play(app: App, name: string, afterKey?: (key: string) => void) {
  const interaction = interactions.find(({ id }) => id === `projects-folder-field-${name}`);
  if (!interaction) throw new Error(`Unknown projects folder interaction: ${name}`);

  for (const step of interaction.steps) {
    if ("press" in step && step.press !== undefined) await app.press(`id:${infoHintID(step.press)}`);
    else if ("hover" in step && step.hover !== undefined) await app.hover(`id:${infoHintID(step.hover)}`);
    else if ("type" in step && step.type !== undefined) await app.type(`id:${step.type}`, step.text);
    else if ("key" in step && step.key !== undefined) {
      await app.keyboard.press(step.key.toLowerCase());
      afterKey?.(step.key);
    } else if ("waitFor" in step && step.waitFor !== undefined) await app.waitFor(`id:${infoHintID(step.waitFor)}`);
  }
}

function namedInputs(node: AccessibilityNode | null): AccessibilityNode[] {
  if (!node) return [];
  return node.label === label ? [node] : node.children.flatMap(namedInputs);
}

describe("ProjectsFolderField", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches React's field and input heights and fills in ${scheme}`, async () => {
      const app = await openField(scheme);
      for (const { id } of projectsFolderFieldStates) {
        for (const testID of [id, `${id}-input`, `${id}-info`]) {
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === testID);
          if (!expected) throw new Error(`React reference is missing ${testID}`);
          const selector = `id:${infoHintID(testID)}`;
          // The error shares the row with the field, and one pixel decides whether its last word wraps.
          if (testID === "projects-folder-field-load-failed") {
            expectReactHeightAroundLines(app, react.nodes, testID, { lines: [18], most: 1 });
            expectReactBox({ testID, fill: app.viewStyle(selector)?.backgroundColor ?? null }, { testID, fill: expected.background });
            continue;
          }
          expectReactBox({
            testID,
            height: app.layout(selector)?.height,
            fill: app.viewStyle(selector)?.backgroundColor ?? null,
          }, { testID, height: expected.bounds.height, fill: expected.background });
        }
      }

      const expected = react.nodes.find((node: { testID: string | null }) => node.testID === `${base}-input`);
      if (!expected) throw new Error(`React reference is missing ${base}-input`);
      await play(app, "input-hover");
      expectReactBox({ id: `${base}-input`, hover: app.viewStyle(`id:${base}-input`)?.backgroundColor ?? null }, {
        id: `${base}-input`, hover: expected.states.hover.background,
      });

      // A disabled React input ignores the pointer, so it keeps its resting fill; the capture's forced hover does not apply.
      const loading = "projects-folder-field-loading-input";
      const resting = react.nodes.find((node: { testID: string | null }) => node.testID === loading);
      await play(app, "disabled-hover");
      expectReactBox({ id: loading, fill: app.viewStyle(`id:${loading}`)?.backgroundColor ?? null }, { id: loading, fill: resting?.background });
    });
  }

  test("draws the translated label, error, and each controlled value", async () => {
    const app = await openField();
    const referenceTexts = reactLight.nodes.map((node: { text?: string }) => node.text).filter(Boolean);
    expect(referenceTexts).toContain(label);
    expect(referenceTexts).toContain(loadError);
    for (const text of referenceTexts) expect(app.texts()).toContain(text);
    for (const { id, props } of projectsFolderFieldStates) {
      expect(app.value(`id:${id}-input`)).toBe(props.value ?? "");
      expect(app.count(`id:${id}-error`)).toBe(props.loadFailed ? 1 : 0);
    }
  });

  test("labels the textbox and hint in every state and disables the field during a load or read failure", async () => {
    const app = await openField();
    const inputs = namedInputs(app.accessibility());
    expect(inputs.map((node) => node.disabled)).toEqual(projectsFolderFieldStates.map(({ props }) => props.value === undefined));
    for (const input of inputs) {
      if (input.role) expect(input.role).toBe("textbox");
      expect(input.name).toBe(label);
    }
    for (const { id, props } of projectsFolderFieldStates) {
      expect(app.accessibility(`id:${id}-info-trigger`)).toMatchObject({ role: "button", name: infoLabel, disabled: false });
      if (props.value === undefined) {
        await expect(app.type(`id:${id}-input`, "x")).rejects.toMatchObject({
          message: `the input \`id:${id}-input\` is not editable`,
        });
        expect(app.value(`id:${id}-input`)).toBe("");
        expect(probeCount(app, `${id}:edit`)).toBe(0);
        expect(probeCount(app, `${id}:blur`)).toBe(0);
      }
    }
  });

  test("Tab reaches the field after the hint and Enter blurs an unchanged field without a write", async () => {
    const app = await openField();
    await play(app, "keyboard-focus");
    await app.keyboard.press("enter");
    expect(probeCount(app, `${base}:blur`)).toBe(1);
    expect(probeCount(app, `${base}:save:~/work`)).toBe(0);
    expect(app.value(`id:${base}-input`)).toBe("~/work");
  });

  test("Tab skips the disabled field and reaches the next hint", async () => {
    const app = await openField();
    await play(app, "disabled-tab");
    expect(app.accessibility("id:projects-folder-field-narrow-info-trigger")?.expanded).toBe(true);
    expect(probeCount(app, "projects-folder-field-load-failed:blur")).toBe(0);
  });

  test("Enter blurs and saves the trimmed draft once; Escape goes to Settings and leaves editing alone", async () => {
    const app = await openField();
    await play(app, "enter-save", (key) => {
      if (key !== "Escape") return;
      expect(app.value(emptyInput)).toBe("  ~/new  ");
      expect(probeCount(app, `${empty}:blur`)).toBe(0);
      expect(probeCount(app, `${empty}:closeSettings`)).toBe(1);
    });
    expect(app.value(emptyInput)).toBe("  ~/new  ");
    expect(probeCount(app, `${empty}:edit`)).toBe(9);
    expect(probeCount(app, `${empty}:blur`)).toBe(1);
    expect(probeCount(app, `${empty}:save:~/new`)).toBe(1);
    await app.keyboard.press("enter");
    expect(probeCount(app, `${empty}:blur`)).toBe(1);
  });

  test("Tab away saves the changed path once", async () => {
    const app = await openField();
    await play(app, "tab-save");
    expect(app.value(emptyInput)).toBe("~/other");
    expect(probeCount(app, `${empty}:blur`)).toBe(1);
    expect(probeCount(app, `${empty}:save:~/other`)).toBe(1);
  });

  test("caps edits passed to the settings owner", async () => {
    const app = await openField();
    await app.paste(emptyInput, { text: "x".repeat(4097) });
    expect(app.value(emptyInput)).toBe("x".repeat(4096));
    expect(probeCount(app, `${empty}:edit`)).toBe(1);
  });

  test("an oversized edit to a populated path does not replace the draft or write a truncated path", async () => {
    const app = await openField();
    const input = `id:${base}-input`;
    const oversizedEdit = `~/new${"/".repeat(4091)}k`;
    await app.paste(input, { text: oversizedEdit });
    expect(probeCount(app, `${base}:edit`)).toBe(0);
    await app.submit(input);
    expect(probeCount(app, `${base}:blur`)).toBe(1);
    expect(app.storage()[PROBE_KEY] ?? "").not.toContain(`${base}:save:`);
  });

  for (const action of ["hint-hover", "hint-press", "hint-escape", "hint-outside-press"]) {
    test(`${action} follows the Settings info hint`, async () => {
      const app = await openField();
      expect(app.accessibility(baseHint)?.expanded).toBe(false);
      await play(app, action);
      if (action === "hint-escape" || action === "hint-outside-press") {
        await app.waitUntil(() => !app.shows(basePopup));
        expect(app.accessibility(baseHint)?.expanded).toBe(false);
      } else {
        expect(app.accessibility(baseHint)?.expanded).toBe(true);
        expect(app.texts()).toContain(help);
      }
    });
  }
});
