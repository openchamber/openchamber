import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { filePathLabelStates } from "../../src/ui/file-path-label.states";
import interactions from "../../units/file-path-label/interactions.json";
import reactDark from "../../units/file-path-label/react.dark.layout.json";
import reactLight from "../../units/file-path-label/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

describe("FilePathLabel", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches React's label heights and fills, ${scheme}`, async () => {
      const app = await openUnit("file-path-label", { colorScheme: scheme });
      for (const { id, trailing } of filePathLabelStates) {
        const ids = trailing ? [id, `${id}-frame`, `${id}-trailing`] : [id, `${id}-frame`];
        for (const testID of ids) {
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === testID);
          if (!expected) throw new Error(`React layout is missing ${testID}`);
          const selector = `id:${testID}`;
          expectReactBox({ testID, height: app.layout(selector)?.height, fill: app.viewStyle(selector)?.backgroundColor ?? null }, {
            testID, height: expected.bounds.height, fill: expected.background,
          });
        }
      }
    });
  }

  test("shows React's texts and falls back to the last path segment when space runs out", async () => {
    const app = await openUnit("file-path-label");
    for (const { id, visiblePath, props } of filePathLabelStates) {
      if (visiblePath) await app.waitFor(`id:${id} >> text:${visiblePath}`);
      if (visiblePath !== props.path) expect(app.shows(`id:${id} >> text:${props.path}`)).toBe(false);
    }
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
    expect(texts).not.toContain("");
  });

  test("restores the full path when the label grows again", async () => {
    const app = await openUnit("file-path-label");
    const base = "id:file-path-label-base";
    await app.waitFor(`${base} >> text:src/components/label.tsx`);
    await app.setViewport(144, 800);
    await app.waitFor(`${base} >> text:label.tsx`);
    await app.setViewport(1280, 800);
    await app.waitFor(`${base} >> text:src/components/label.tsx`);
  });

  test("keeps the path and its trailing decoration left to right in an RTL frame", async () => {
    const app = await openUnit("file-path-label");
    const label = app.layout("id:file-path-label-rtl")!;
    const text = app.layout("id:file-path-label-rtl >> text:src/المستندات/ملف.ts")!;
    const trailing = app.layout("id:file-path-label-rtl-trailing")!;
    expect(text.x).toBe(label.x);
    expect(trailing.x).toBeGreaterThan(text.x);
  });

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const state = filePathLabelStates.find((item) => item.id === from);
      if (!state) throw new Error(`Unknown fixture state ${from}`);
      const { props, localizedTitle } = state;
      const title = localizedTitle ? `Copy file path (${props.path})` : props.title === undefined ? props.path : props.title;
      const app = await openUnit("file-path-label", { platform: "linux", clock: {} });
      const count = (text: string) => app.texts().filter((shown) => shown === text).length;
      if (title) {
        expect(count(title)).toBe(0);
        const [enter, leave] = steps;
        await app.hover(`id:${enter.hover}`);
        await app.waitUntil(() => count(title) === 1);
        await app.hover(`id:${leave.hover}`);
        await app.waitUntil(() => count(title) === 0);
      } else {
        const before = app.texts();
        await app.hover(`id:${steps[0].hover}`);
        await app.wait(600);
        expect(app.texts()).toEqual(before);
      }
    });
  }
});
