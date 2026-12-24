import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { mcpSkillsCheckboxStates } from "../../src/ui/mcp-skills-checkbox.states";
import interactions from "../../units/mcp-skills-checkbox/interactions.json";
import reactDark from "../../units/mcp-skills-checkbox/react.dark.layout.json";
import reactLight from "../../units/mcp-skills-checkbox/react.light.layout.json";
import { infoHintID } from "../helpers/info-hint";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "mcp-skills-checkbox";
const label = "مهارات من خوادم MCP";
const infoLabel = "مزيد من المعلومات";
const infoText = "يتيح لخوادم MCP المتصلة تقديم مهارات للوكلاء. الخادم الذي يقدم مهارات يتوقف عن إضافة تعليماته الخاصة إلى الموجّه. ميزة تجريبية في OpenCode.";

async function openCheckbox(colorScheme?: "light" | "dark") {
  const app = await openUnit(unit, { colorScheme });
  await app.waitFor("id:fixture");
  return app;
}

async function playInteraction(name: string) {
  const interaction = interactions.find(({ id }) => id === `${unit}-${name}`);
  if (!interaction) throw new Error(`Unknown interaction: ${name}`);

  const app = await openCheckbox();
  for (const step of interaction.steps) {
    if ("press" in step && step.press !== undefined) await app.press(`id:${infoHintID(step.press)}`);
    if ("hover" in step && step.hover !== undefined) await app.hover(`id:${infoHintID(step.hover)}`);
    if ("waitFor" in step && step.waitFor !== undefined) await app.waitFor(`id:${infoHintID(step.waitFor)}`);
    if ("key" in step && step.key !== undefined) {
      await app.keyboard.press(step.key === "Enter" ? "return" : step.key.toLowerCase());
    }
  }
  return { app, id: interaction.from };
}

describe("McpSkillsCheckbox", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every row and control has React's height and fill and shows React's text in ${scheme}`, async () => {
      const app = await openCheckbox(scheme);
      for (const { id, enabled } of mcpSkillsCheckboxStates) {
        const parts = [id, `${id}-frame`, `${id}-checkbox`, `${id}-info`];
        if (enabled === true) parts.push(`${id}-checkbox-mark`);
        for (const part of parts) {
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === part);
          if (!expected) throw new Error(`Missing React reference node: ${part}`);
          expectReactBox({
            id: part,
            height: app.layout(`id:${infoHintID(part)}`)?.height,
            fill: app.viewStyle(`id:${infoHintID(part)}`)?.backgroundColor ?? null,
          }, { id: part, height: expected.bounds.height, fill: expected.background });
        }
      }
      const texts = app.texts();
      expect(texts).toContain(label);
      for (const node of react.nodes) if (node.text) expect(texts).toContain(node.text);
    });
  }

  test("rows, boxes and hint buttons expose the React roles, names and values", async () => {
    const app = await openCheckbox();
    for (const { id, enabled } of mcpSkillsCheckboxStates) {
      const row = app.accessibility(`id:${id}`);
      const value = String(enabled === true);
      expect(row).toMatchObject({ role: "button", pressed: value, disabled: enabled === null });
      expect(row?.name).toContain(label);
      expect(app.accessibility(`id:${id}-checkbox`)).toMatchObject({
        role: "checkbox", name: "", checked: value, disabled: enabled === null,
      });
      expect(app.accessibility(`id:${id}-info-trigger`)).toMatchObject({
        role: "button", name: infoLabel, disabled: false, expanded: false,
      });
    }
  });

  for (const name of ["row-press", "box-press", "row-enter", "row-space", "box-space"]) {
    test(`${name} saves one new value and refreshes the skills once`, async () => {
      const { app, id } = await playInteraction(name);
      const checked = name !== "box-press";
      await app.waitUntil(() => probeCount(app, `${id}:onChanged`) === 1);
      expect(probeCount(app, `${id}:save:${checked}`)).toBe(1);
      expect(probeCount(app, `${id}:save:${!checked}`)).toBe(0);
      expect(app.accessibility(`id:${id}`)?.pressed).toBe(String(checked));
      expect(app.accessibility(`id:${id}-checkbox`)?.checked).toBe(String(checked));
      expect(app.shows(`id:${id}-checkbox-mark`)).toBe(checked);
    });
  }

  test("Enter on the checkbox leaves it unchecked", async () => {
    const { app, id } = await playInteraction("box-enter");
    expect(app.accessibility(`id:${id}-checkbox`)?.checked).toBe("false");
    expect(probeCount(app, `${id}:save:true`)).toBe(0);
    expect(probeCount(app, `${id}:onChanged`)).toBe(0);
  });

  test("an unresolved or failed read disables toggle presses without disabling help", async () => {
    const app = await openCheckbox();
    for (const id of [`${unit}-loading`, `${unit}-read-error`]) {
      await expect(app.press(`id:${id}`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      await expect(app.press(`id:${id}-checkbox`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expect(app.accessibility(`id:${id}-checkbox`)?.checked).toBe("false");
      expect(probeCount(app, `${id}:save:true`)).toBe(0);
      expect(probeCount(app, `${id}:onChanged`)).toBe(0);
    }
  });

  test("a failed write restores the previous value without refreshing the skills", async () => {
    const { app, id } = await playInteraction("write-rollback");
    await app.waitUntil(() => probeCount(app, `${id}:save:false`) === 1);
    expect(app.accessibility(`id:${id}-checkbox`)?.checked).toBe("true");
    expect(probeCount(app, `${id}:onChanged`)).toBe(0);
  });

  for (const name of ["narrow-help-hover", "rtl-help-press", "disabled-help", "help-focus", "help-enter"]) {
    test(`${name} shows the translated help without saving`, async () => {
      const { app, id } = await playInteraction(name);
      expect(app.accessibility(`id:${id}-info-trigger`)?.expanded).toBe(true);
      expect(app.texts()).toContain(infoText);
      expect(probeCount(app, `${id}:save:true`)).toBe(0);
      expect(probeCount(app, `${id}:save:false`)).toBe(0);
      expect(probeCount(app, `${id}:onChanged`)).toBe(0);
    });
  }

  for (const name of ["help-escape", "help-dismiss-press", "help-dismiss-outside"]) {
    test(`${name} closes the help`, async () => {
      const { app, id } = await playInteraction(name);
      await app.waitFor(`id:${id}-info-popup`, { state: "gone" });
      expect(app.accessibility(`id:${id}-info-trigger`)?.expanded).toBe(false);
      expect(probeCount(app, `${id}:onChanged`)).toBe(0);
      if (name === "help-dismiss-outside") {
        await app.waitUntil(() => probeCount(app, `${unit}-off:onChanged`) === 1);
        expect(probeCount(app, `${unit}-off:save:true`)).toBe(1);
      }
    });
  }
});
