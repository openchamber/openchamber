import { expect, test } from "nsh/test";

import { ADD_PLUGIN_DIALOG, addPluginDialogFrame } from "../../src/ui/add-plugin-dialog.states";
import { headless, openUnit } from "../../tests/helpers/open-unit";
import reactDark from "../../units/add-plugin-dialog/react.dark.layout.json";
import reactLight from "../../units/add-plugin-dialog/react.light.layout.json";

const frame = addPluginDialogFrame(ADD_PLUGIN_DIALOG);

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`add-plugin-dialog fixture, ${scheme}`, async () => {
    const app = await openUnit(frame.id, { platform: "linux", colorScheme: scheme, width: frame.width, height: frame.height });
    expect(app.layout(`id:${frame.id}`)).not.toBeNull();
    if (headless(app)) return;
    await app.setViewport(Math.ceil(react.root.width), Math.ceil(react.root.height));
    await app.screenshot(`units/${frame.id}/linux.${scheme}.png`);
  });
}
