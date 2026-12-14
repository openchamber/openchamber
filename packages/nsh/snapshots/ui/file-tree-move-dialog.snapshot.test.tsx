import { expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { fileTreeMoveDialogStates } from "../../src/ui/file-tree-move-dialog.states";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const state of fileTreeMoveDialogStates) {
  for (const colorScheme of ["light", "dark"] as const) {
    test(`${state.id} fixture, ${colorScheme}`, async () => {
      const app = await openUnit(state.id, { ...state.viewport, colorScheme }, { reportPlatform: "true" });
      await app.waitFor(`id:${state.id}-frame`);
      if (state.props.pendingMove) await app.waitFor(`id:${state.id}`);
      expect(app.layout("id:fixture")).not.toBeNull();
      if (headless(app)) return;
      await app.waitUntil(() => app.storage()[PROBE_KEY]?.startsWith("platform:") === true);
      const os = app.storage()[PROBE_KEY].slice("platform:".length);
      const variant = state.id === "file-tree-move-dialog" ? "" : `${state.id.slice("file-tree-move-dialog-".length)}.`;
      await app.screenshot(`units/file-tree-move-dialog/${variant}${os}.${colorScheme}.png`);
    });
  }
}
