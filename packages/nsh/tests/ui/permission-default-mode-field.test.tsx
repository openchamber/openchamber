import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";
import { expectChoiceKeepsFocus } from "../helpers/chip-focus";
import { permissionDefaultModeFieldStates } from "../../src/ui/permission-default-mode-field.states";
import reactDark from "../../units/permission-default-mode-field/react.dark.layout.json";
import reactLight from "../../units/permission-default-mode-field/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

describe("PermissionDefaultModeField", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("permission-default-mode-field", { colorScheme: scheme });
      for (const { id } of permissionDefaultModeFieldStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("permission-default-mode-field");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("the three modes show, and the safety net cannot be chosen while it is unavailable", async () => {
    const app = await openUnit("permission-default-mode-field");
    const texts = app.texts();
    for (const label of ["Permissions", "Ask every time", "Safety net", "Accept everything"]) expect(texts).toContain(label);
    const scope = "id:permission-default-mode-field-base";
    expect(app.enabled(`${scope} >> text:Safety net`)).toBe(false);
    expect(app.enabled(`${scope} >> text:Accept everything`)).toBe(true);
  });

  test("Space and Enter on a mode keep the focus on it", async () => {
    const app = await openUnit("permission-default-mode-field");
    const chip = (mode: string) => `id:permission-default-mode-field-base-modes-chip-${mode}`;
    await expectChoiceKeepsFocus(app, { from: chip("ask"), to: chip("auto"), tabsToTarget: 4, tabsBetween: 2 });
  });
});
