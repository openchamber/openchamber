import { describe, expect, test } from "nsh/test";

import { referenceMetaEditorsStates } from "../../src/ui/reference-meta-editors.states";
import interactions from "../../units/reference-meta-editors/interactions.json";
import reactDark from "../../units/reference-meta-editors/react.dark.layout.json";
import reactLight from "../../units/reference-meta-editors/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHeightsAndFills, expectHoverFill } from "../helpers/reference-a";

const unit = "reference-meta-editors";
const checkbox = `${unit}-control-checkbox`;
const selected = `${unit}-control-selected-checkbox`;
const disabled = `${unit}-control-disabled-checkbox`;

describe("ReferenceMetaEditors", () => {
  for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`draws every state and grid cell at React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const state of referenceMetaEditorsStates) {
        const { id } = state;
        const parts = [id, `${id}-label`, `${id}-value`];
        if (state.kind === "assignees") {
          const { assignees, control } = state.props;
          if (!control || control === "null") parts.push(...assignees.map((person) => `${id}-person-${person.id}`));
          if (control === "checkbox") parts.push(`${id}-checkbox`);
        }
        for (const part of parts) {
          const expected = reference.nodes.find((node: { testID: string }) => node.testID === part);
          expect(expected).toBeDefined();
          expect(app.count(`id:${part}`)).toBe(expected?.bounds.height === 0 ? 0 : 1);
        }
      }
      expectHeightsAndFills(app, reference);
    });
  }

  test("draws the translated term, literal values and full load error", async () => {
    const app = await openUnit(unit);
    expect(app.texts()).toContain("Asignados");
    expect(app.texts()).toContain("0");
    expect(app.texts()).toContain("No se pudo cargar la lista: HTTP 403");
    const texts = app.texts().map((text) => text.trim());
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text.trim());
  });

  test("wraps assignees in a narrow value and reverses the order on screen in RTL", async () => {
    const app = await openUnit(unit);
    const person = (state: string, id: string) => app.layout(`id:${unit}-${state}-person-${id}`);
    expect(person("assignees", "grace")?.y).toBe(person("assignees", "ada")?.y);
    expect(person("narrow", "grace")?.y ?? 0).toBeGreaterThan(person("narrow", "ada")?.y ?? 0);
    expect(person("rtl", "ada")?.x ?? 0).toBeGreaterThan(person("rtl", "grace")?.x ?? 0);
  });

  test("an empty list stays empty and a supplied control takes the place of the roster", async () => {
    const app = await openUnit(unit);
    for (const state of ["empty", "false-control", "control", "control-selected", "control-disabled", "control-loading"]) {
      expect(app.count(`id:${unit}-${state}-person-ada`)).toBe(0);
    }
    expect(app.texts()).toContain("Cargando…");
    for (const [id, checked, isDisabled] of [[checkbox, "false", false], [selected, "true", false], [disabled, "false", true]] as const) {
      expect(app.accessibility(`id:${id}`)).toMatchObject({
        role: "checkbox",
        name: "Editar asignados",
        checked,
        disabled: isDisabled,
      });
    }
    await expect(app.press(`id:${disabled}`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `${disabled}:true`)).toBe(0);
    expect(app.accessibility(`id:${disabled}`)?.checked).toBe("false");
  });

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const app = await openUnit(unit);
      const control = `${from}-checkbox`;
      for (const step of steps) {
        if ("hover" in step) await expectHoverFill(app, reactLight, step.hover);
        else if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
        else if ("press" in step && step.press) await app.press(`id:${step.press}`);
        else if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
      }
      const toggledOn = id === `${unit}-control-pressed` || id === `${unit}-control-space`;
      const toggledOff = control === selected;
      if (steps.some((step) => "key" in step && step.key === "Tab")) {
        expect(probeCount(app, `${control}:focus`)).toBe(1);
      }
      expect(probeCount(app, `${control}:true`)).toBe(toggledOn ? 1 : 0);
      expect(probeCount(app, `${control}:false`)).toBe(toggledOff ? 1 : 0);
      expect(app.accessibility(`id:${control}`)?.checked).toBe(String(toggledOn));
    });
  }
});
