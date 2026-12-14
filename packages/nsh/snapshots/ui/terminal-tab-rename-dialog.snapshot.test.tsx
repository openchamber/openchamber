import { expect, test } from "nsh/test";

import { TERMINAL_RENAME_UNIT, terminalRenameState } from "../../src/ui/terminal-tab-rename-dialog.states";
import reactDark from "../../units/terminal-tab-rename-dialog/react.dark.layout.json";
import reactLight from "../../units/terminal-tab-rename-dialog/react.light.layout.json";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`terminal-tab-rename-dialog fixture, ${scheme}`, async () => {
    const app = await openUnit(TERMINAL_RENAME_UNIT, {
      colorScheme: scheme,
      width: Math.ceil(react.root.width),
      height: Math.ceil(react.root.height),
    });
    expect(app.layout(`id:${terminalRenameState().id}`)).not.toBeNull();
    if (!headless(app)) await app.screenshot(`units/terminal-tab-rename-dialog/macos.${scheme}.png`);
  });
}
