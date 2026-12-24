import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { walkthroughHunkRunStates } from "../../src/ui/walkthrough-hunk-run.states";
import { walkthroughHunkRunFileDiffs } from "../../units/walkthrough-hunk-run/file-diffs";
import reactDark from "../../units/walkthrough-hunk-run/react.dark.layout.json";
import reactLight from "../../units/walkthrough-hunk-run/react.light.layout.json";
import { heightAroundTexts } from "../helpers/wrapped-text";
import { openUnit, probeCount } from "../helpers/open-unit";

describe("WalkthroughHunkRun", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("walkthrough-hunk-run", { colorScheme: scheme });
      for (const { id } of walkthroughHunkRunStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`React layout is missing ${id}`);
        if (walkthroughHunkRunFileDiffs.has(id)) expect(expected.bounds.height).toBeGreaterThan(0);
        const around = (height: number | undefined) =>
          id === "walkthrough-hunk-run-narrow" ? heightAroundTexts(height, [{ height, line: 20 }]) : height;
        expectReactBox({ id, height: around(app.layout(`id:${id}`)?.height), fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: around(expected.bounds.height) ?? 0, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("walkthrough-hunk-run");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
    for (const [id, diff] of walkthroughHunkRunFileDiffs) {
      // A wrapped line is drawn as one text for each row.
      const drawn = app.accessibility(`id:${id}`)?.name.replace(/\s+/g, " ");
      for (const line of [...diff.deletionLines, ...diff.additionLines]) {
        expect(drawn).toContain(line.trim().replace(/\s+/g, " "));
      }
    }
  });

  test("registers the find handle once under the run key, including an empty string key", async () => {
    const app = await openUnit("walkthrough-hunk-run");
    for (const { id, props: { runKey } } of walkthroughHunkRunStates) {
      const expected = walkthroughHunkRunFileDiffs.has(id) && runKey !== undefined ? 1 : 0;
      expect(probeCount(app, `${id}:attached:${runKey}`)).toBe(expected);
      expect(probeCount(app, `${id}:invalid-line:false`)).toBe(expected);
      expect(probeCount(app, `${id}:detached:${runKey}`)).toBe(0);
    }
  });

  test("clears the old find registration when the run key changes", async () => {
    const app = await openUnit("walkthrough-hunk-run", {}, { rekey: "true" });
    const id = "walkthrough-hunk-run-base";
    const key = "intro::0::settings";
    await app.waitUntil(() => probeCount(app, `${id}:attached:${key}:updated`) > 0);
    expect(probeCount(app, `${id}:attached:${key}`)).toBe(1);
    expect(probeCount(app, `${id}:detached:${key}`)).toBe(1);
    expect(probeCount(app, `${id}:attached:${key}:updated`)).toBe(1);
    expect(probeCount(app, `${id}:invalid-line:false`)).toBe(2);
  });

  test("renders and registers nothing while the caller has no prepared diff", async () => {
    const app = await openUnit("walkthrough-hunk-run", {}, { omitPreparedDiff: "true" });
    for (const { id, props: { runKey } } of walkthroughHunkRunStates) {
      expect(app.layout(`id:${id}`)?.height ?? 0).toBe(0);
      expect(probeCount(app, `${id}:attached:${runKey}`)).toBe(0);
      expect(probeCount(app, `${id}:invalid-line:false`)).toBe(0);
    }
  });
});
