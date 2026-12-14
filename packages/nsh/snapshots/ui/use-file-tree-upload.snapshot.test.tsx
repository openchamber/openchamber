import { expect, test } from "nsh/test";

import { fileTreeUploadStates } from "../../src/ui/use-file-tree-upload.states";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const state of fileTreeUploadStates) {
  for (const scheme of ["light", "dark"] as const) {
    test(`${state.id} fixture, ${scheme}`, async () => {
      const app = await openUnit(state.id, { width: state.width, height: state.height, colorScheme: scheme });
      await app.waitFor(`id:${state.id}-frame`);
      if (state.initial.some(({ result }) => result === "already-exists")) {
        await app.waitFor(`id:${state.id}-popup`);
      } else if (state.initial.length) {
        await app.waitFor(`id:${state.id}-notice-title`);
      }
      expect(app.layout("id:fixture")?.height).toBe(state.height);
      if (!headless(app)) await app.screenshot(`units/use-file-tree-upload/${state.id}.${scheme}.png`);
    });
  }
}
