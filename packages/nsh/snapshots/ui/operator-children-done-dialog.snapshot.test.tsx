import { expect, test } from "nsh/test";

import { operatorChildrenDoneDialogStates } from "../../src/ui/operator-children-done-dialog.states";
import { headless, openUnit } from "../../tests/helpers/open-unit";

const unit = "operator-children-done-dialog";

for (const scheme of ["light", "dark"] as const) {
  test(`${unit} fixture, ${scheme}`, async () => {
    const state = operatorChildrenDoneDialogStates[0];
    const app = await openUnit(unit, { width: state.width, height: state.height, colorScheme: scheme }, { state: state.id });
    await app.waitFor(`id:${state.id}`);
    expect(app.layout("id:fixture")).not.toBeNull();
    if (headless(app)) return;
    await app.screenshot(`units/${unit}/macos.${scheme}.png`);
  });
}
