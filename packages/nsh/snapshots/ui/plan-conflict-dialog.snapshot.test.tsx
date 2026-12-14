import { expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { planConflictDialogStates } from "../../src/ui/plan-conflict-dialog.states";
import reactDark from "../../units/plan-conflict-dialog/react.dark.layout.json";
import reactLight from "../../units/plan-conflict-dialog/react.light.layout.json";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  for (const state of planConflictDialogStates) {
    test(`${state.id} fixture, ${scheme}`, async () => {
      const app = await openUnit(state.id, { platform: "linux", colorScheme: scheme, width: state.width }, { reportPlatform: "true" });
      const fixture = app.layout("id:fixture");
      expect(fixture).not.toBeNull();
      if (!fixture || headless(app)) return;
      await app.waitUntil(() => app.storage()[PROBE_KEY]?.startsWith("platform:") === true);
      const os = app.storage()[PROBE_KEY].slice("platform:".length);
      const part = state.closed ? "open" : state.conflict === "loading" || state.conflict === "gone"
        ? state.conflict : state.conflict.chunks.some((chunk) => chunk.type === "conflict") ? "part" : "resolve";
      await app.waitFor(`id:${state.id}-${part}`);
      const primary = state === planConflictDialogStates[0];
      await app.setViewport(primary ? Math.ceil(Math.max(fixture.width, react.root.width)) : state.width, Math.ceil(fixture.height));
      await app.screenshot(`units/plan-conflict-dialog/${os}.${scheme}${primary ? "" : `.${state.id}`}.png`);
    });
  }
}
