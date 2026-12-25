import { expectReactBox, withoutTriggerSheen } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { compactionSettingsStates } from "../../src/ui/compaction-settings.states";
import reactDark from "../../units/compaction-settings/react.dark.layout.json";
import reactLight from "../../units/compaction-settings/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";
import { expectReactHeightAroundLines } from "../helpers/wrapped-text";

const BASE = "compaction-settings-base";
const loaded = (app: App) => app.waitUntil(() => app.accessibility(`id:${BASE}-keep`)?.disabled === false, { timeout: 2000 });

describe("CompactionSettings", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", withoutTriggerSheen(reactDark)]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("compaction-settings", { colorScheme: scheme });
      await loaded(app);
      const ids = compactionSettingsStates.flatMap(({ id }) => [id, `${id}-keep`, `${id}-buffer`, `${id}-auto`, `${id}-background`]);
      for (const id of ids) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`React layout is missing ${id}`);
        const fill = app.viewStyle(`id:${id}`)?.backgroundColor ?? null;
        if (compactionSettingsStates.some((state) => state.id === id)) {
          const description = expectReactHeightAroundLines(app, react.nodes, `${id}-description`, { lines: [18.75] });
          expectReactHeightAroundLines(app, react.nodes, id, { inside: [description] });
          expectReactBox({ id, fill }, { id, fill: expected.background });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill }, { id, height: expected.bounds.height, fill: expected.background });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("compaction-settings");
    await loaded(app);
    expectReactTexts(app, reactLight.nodes);
  });

  test("reads the config: a keep count outside the steps, a percent buffer, background off", async () => {
    const app = await openUnit("compaction-settings");
    await loaded(app);
    expect(app.texts()).toContain("12.3K tokens");
    expect(app.texts()).toContain("20%");
    expect(app.accessibility(`id:${BASE}-background`)?.pressed).toBe("false");
    expect(app.accessibility(`id:${BASE}-auto`)?.pressed).toBe("true");
  });

  test("turning auto off writes it once and disables the buffer and background", async () => {
    const app = await openUnit("compaction-settings");
    await loaded(app);
    await app.press(`id:${BASE}-auto`);
    await app.waitUntil(() => probeCount(app, `write:${BASE}:{"auto":false}`) === 1, { timeout: 1000 });
    await app.waitUntil(() => app.accessibility(`id:${BASE}-buffer`)?.disabled === true, { timeout: 1000 });
    expect(app.accessibility(`id:${BASE}-background`)?.disabled).toBe(true);
  });

  test("choosing the default keep writes null", async () => {
    const app = await openUnit("compaction-settings");
    await loaded(app);
    await app.press(`id:${BASE}-keep`);
    await app.waitUntil(() => app.count(`id:${BASE}-keep-item-default`) > 0, { timeout: 1000 });
    await app.press(`id:${BASE}-keep-item-default`);
    await app.waitUntil(() => probeCount(app, `write:${BASE}:{"keepTokens":null}`) === 1, { timeout: 1000 });
  });

  test("the selects are labelled", async () => {
    const app = await openUnit("compaction-settings");
    expect(app.accessibility(`id:${BASE}-keep`)?.name).toBe("Recent context kept");
  });
});
