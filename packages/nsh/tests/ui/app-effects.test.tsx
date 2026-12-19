import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { appEffectsStates } from "../../src/ui/app-effects.states";
import reactDark from "../../units/app-effects/react.dark.layout.json";
import reactLight from "../../units/app-effects/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

describe("SyncAppEffects", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`draws nothing of its own, as React, ${scheme}`, async () => {
      const app = await openUnit("app-effects", { colorScheme: scheme });
      for (const { id: state } of appEffectsStates) {
        const id = `${state}-frame`;
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        expect({ id, inReact: expected !== undefined }).toEqual({ id, inReact: true });
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height }, { id, height: expected?.bounds.height });
      }
      expect(app.texts()).toEqual([]);
    });
  }

  test("starts the app and runtime effects once, with whether background work runs", async () => {
    const app = await openUnit("app-effects");
    expect(probeCount(app, "app-effects-background:app:true")).toBe(1);
    expect(probeCount(app, "app-effects-background:runtime:true")).toBe(1);
    expect(probeCount(app, "app-effects-foreground:app:false")).toBe(1);
    expect(probeCount(app, "app-effects-foreground:runtime:false")).toBe(1);
  });

  test("SyncRuntimeEffects alone runs only the runtime effects", async () => {
    const app = await openUnit("app-effects");
    expect(probeCount(app, "app-effects-runtime-only:runtime:true")).toBe(1);
    expect(probeCount(app, "app-effects-runtime-only:app:true")).toBe(0);
    expect(app.texts()).toEqual([]);
  });
});
