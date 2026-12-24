import { describe, expect, test } from "nsh/test";

import { markdownUiBlockStates } from "../../src/ui/markdown-ui-block.states";
import reactDark from "../../units/markdown-ui-block/react.dark.layout.json";
import reactLight from "../../units/markdown-ui-block/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";
import { expectReactBox } from "../helpers/react-box";

/** Headless tests do not report views without height, so a frame of height 0 shows as two row gaps between its neighbours, as in React. */
function expectEmptyBetween(app: Awaited<ReturnType<typeof openUnit>>, before: string, empty: string, after: string) {
  const upper = app.layout(`id:${before}`);
  const lower = app.layout(`id:${after}`);
  if (!upper || !lower) throw new Error(`No layout around ${empty}`);
  expect(app.count(`id:${empty}`)).toBe(0);
  expect(lower.y - (upper.y + upper.height)).toBe(24);
}

describe("MarkdownUiBlock", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("markdown-ui-block", { colorScheme: scheme });
      for (const { id } of markdownUiBlockStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`React fixture is missing ${id}`);
        if (expected.bounds.height === 0) {
          expectEmptyBetween(app, "markdown-ui-block-rtl", id, "markdown-ui-block-image-ready");
          continue;
        }
        expect(app.count(`id:${id}`)).toBe(1);
        const layout = app.layout(`id:${id}`);
        if (!layout) throw new Error(`NSH fixture has no layout for ${id}`);
        expectReactBox({
          id,
          height: layout.height,
          fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null,
        }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
      const texts = app.texts();
      for (const { text } of react.nodes) if (text) expect(texts).toContain(text);
    });
  }

  test("keeps unavailable source verbatim and draws no line for empty source", async () => {
    const app = await openUnit("markdown-ui-block");
    for (const { id, props, rendererReady } of markdownUiBlockStates) {
      if (rendererReady) continue;
      if (props.code) expect(app.texts()).toContain(props.code);
      else expectEmptyBetween(app, "markdown-ui-block-rtl", id, "markdown-ui-block-image-ready");
    }
  });

  test("passes the exact fence and reply metadata to the selected renderer", async () => {
    const app = await openUnit("markdown-ui-block", {}, { inspectProps: "true" });
    const imageCode = 'root = Stack([Button("Continuer")])';
    const imageArgs = JSON.stringify([imageCode, true]);
    expect(app.texts()).toContain(imageCode);
    expect(app.texts()).not.toContain(imageArgs);
    await app.host.send("markdown-ui-block:ready");
    await app.waitUntil(() => app.texts().includes(imageArgs));
    expect(app.texts()).toEqual([
      imageArgs,
      JSON.stringify(['root = Stack([Badge("Ready")])', true, { sessionId: "session-fixture", messageId: "reply-fixture" }, "/repo"]),
      JSON.stringify(["partial", false, null, ""]),
    ]);
  });

  test("draws the image renderer with an inert button", async () => {
    const app = await openUnit("markdown-ui-block");
    const button = "role:button[Continuer]";
    expect(app.accessibility(button)).toMatchObject({ role: "button", name: "Continuer", disabled: true });
    await expect(app.press(button)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
  });
});
