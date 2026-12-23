import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { rowsSnapshotStates } from "../../src/ui/rows-snapshot.states";
import reactDark from "../../units/rows-snapshot/react.dark.layout.json";
import reactLight from "../../units/rows-snapshot/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

describe("RowsSnapshot", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`leaves the fixture frames empty and matches React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("rows-snapshot", { colorScheme: scheme });
      for (const { id } of rowsSnapshotStates) {
        const frameID = `${id}-frame`;
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === frameID);
        if (!expected) throw new Error(`Missing React layout node for ${frameID}`);
        const layout = app.layout(`id:${frameID}`);
        expectReactBox({ id: expected?.testID, height: layout?.height }, { id: expected?.testID, height: expected.bounds.height });
        expect(layout?.width).toBe(expected.bounds.width);
        expectReactBox({ id: frameID, fill: app.viewStyle(`id:${frameID}`)?.backgroundColor ?? null }, {
          id: frameID, fill: expected.background,
        });
        expect(app.count(`id:${id}`)).toBe(0);
      }
      expect(app.texts()).toEqual(react.nodes.flatMap((node: { text?: string | null }) => node.text ? [node.text] : []));
      expect(app.storage()[PROBE_KEY]).toBeUndefined();
    });
  }

  test("only array replacements notify the current callback, once and with the original references", async () => {
    const app = await openUnit("rows-snapshot", {}, { interactive: "1" });
    const update = (value: string) => app.host.send("rows-snapshot:update", value);
    expect(app.storage()[PROBE_KEY]).toBeUndefined();
    await update("same");
    expect(app.storage()[PROBE_KEY]).toBeUndefined();

    await update("equivalent");
    await app.waitUntil(() => probeCount(app, "primary:initial→equivalent") === 1);
    await update("replace-callback");
    expect(app.storage()[PROBE_KEY]).toBe("primary:initial→equivalent");

    await update("empty");
    await app.waitUntil(() => probeCount(app, "replacement:equivalent→empty") === 1);
    await update("initial");
    await app.waitUntil(() => probeCount(app, "replacement:empty→initial") === 1);
    expect(app.storage()[PROBE_KEY]?.split("\n")).toEqual([
      "primary:initial→equivalent",
      "replacement:equivalent→empty",
      "replacement:empty→initial",
    ]);
  });

  test("ignores updates while unmounted and uses the current rows as the next mount's baseline", async () => {
    const app = await openUnit("rows-snapshot", {}, { interactive: "1" });
    const update = (value: string) => app.host.send("rows-snapshot:update", value);
    await update("unmount");
    await update("empty");
    await update("mount");
    expect(app.storage()[PROBE_KEY]).toBeUndefined();

    await update("initial");
    await app.waitUntil(() => probeCount(app, "primary:empty→initial") === 1);
    expect(app.storage()[PROBE_KEY]).toBe("primary:empty→initial");
  });
});
