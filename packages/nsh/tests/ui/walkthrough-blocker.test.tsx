import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { walkthroughBlockerStates } from "../../src/ui/walkthrough-blocker.states";
import reactDark from "../../units/walkthrough-blocker/react.dark.layout.json";
import reactLight from "../../units/walkthrough-blocker/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactHeightAroundLines } from "../helpers/wrapped-text";

describe("WalkthroughBlocker", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("walkthrough-blocker", { colorScheme: scheme });
      const ids = walkthroughBlockerStates.flatMap(({ id }) => [id, `${id}-title`, `${id}-description`, `${id}-choose`, `${id}-retry`]);
      for (const id of ids) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: expected.background });
        if (id.endsWith("-choose") || id.endsWith("-retry")) {
          expectReactBox({ id, height: app.layout(`id:${id}`)?.height }, { id, height: expected.bounds.height });
        }
      }
      for (const { id } of walkthroughBlockerStates) {
        const title = expectReactHeightAroundLines(app, react.nodes, `${id}-title`, { lines: [20] });
        const description = expectReactHeightAroundLines(app, react.nodes, `${id}-description`, { lines: [18] });
        expectReactHeightAroundLines(app, react.nodes, id, { inside: [title, description] });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("walkthrough-blocker");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text && node.testID?.startsWith("walkthrough-blocker")) expectReactText(texts, node.text);
  });

  test("Refresh shows only for an empty diff, generated files and an old server, and retries once", async () => {
    const app = await openUnit("walkthrough-blocker");
    for (const { id, props } of walkthroughBlockerStates) {
      const retry = props.reason === "empty-diff" || props.reason === "only-generated" || props.reason === "server-unsupported";
      expect({ id, retry: app.count(`id:${id}-retry`) }).toEqual({ id, retry: retry ? 1 : 0 });
    }
    expect(app.accessibility("id:walkthrough-blocker-empty-diff-retry")?.role).toBe("button");
    expect(app.accessibility("id:walkthrough-blocker-empty-diff-retry")?.name).toBe("Refresh");
    await app.press("id:walkthrough-blocker-empty-diff-retry");
    expect(probeCount(app, "retry:walkthrough-blocker-empty-diff")).toBe(1);
  });

  test("a model can be chosen only when the model is the problem", async () => {
    const app = await openUnit("walkthrough-blocker");
    for (const { id, props } of walkthroughBlockerStates) {
      const choose = props.reason === "context-too-small" || props.reason === "structured-output-unsupported" || props.reason === "output-exhausted";
      expect({ id, choose: app.count(`id:${id}-choose`) }).toEqual({ id, choose: choose ? 1 : 0 });
    }
    expect(app.texts()).toContain("Choose the small model");
  });

  test("Tab reaches the first Refresh and Space retries once", async () => {
    const app = await openUnit("walkthrough-blocker");
    await app.keyboard.press("tab");
    await app.keyboard.press("space");
    expect(probeCount(app, "retry:walkthrough-blocker-empty-diff")).toBe(1);
    expect(probeCount(app, "retry:walkthrough-blocker-only-generated")).toBe(0);
  });

  test("a reason without its own text reads as a too-small context, and an empty diff says there is nothing to review", async () => {
    const app = await openUnit("walkthrough-blocker");
    expect(app.texts()).toContain("Nothing to review");
    expect(app.accessibility("id:walkthrough-blocker-no-provider-login-title")?.name).toBe("This diff is too large for the current model");
  });

  test("descriptions name the model, the sizes in thousands, or the unknown model, as React's text hook does", async () => {
    const app = await openUnit("walkthrough-blocker");
    const name = (id: string) => app.accessibility(`id:walkthrough-blocker-${id}-description`)?.name ?? "";
    expect(name("too-small")).toContain("opencode-go/deepseek-v4.1-flash");
    expect(name("too-small")).toContain("413K");
    expect(name("too-small")).toContain("128K");
    expect(name("too-small-unknown")).not.toContain("opencode-go");
    expect(name("refused")).toContain("opencode-go/deepseek-v4.1-flash");
    expect(name("structured")).toContain("opencode-go/deepseek-v4.1-flash");
    expect(name("structured-unknown")).not.toContain("opencode-go");
    expect(name("long")).toContain("a-provider-with-a-rather-long-identifier/a-model-name-that-keeps-going-past-the-panel");
  });

  test("the title is a heading", async () => {
    const app = await openUnit("walkthrough-blocker");
    expect(app.accessibility("id:walkthrough-blocker-no-model-title")?.role).toBe("header");
    expect(app.texts()).toContain("No small model available");
  });

  test("hovering Refresh explains it", async () => {
    const app = await openUnit("walkthrough-blocker");
    await app.hover("id:walkthrough-blocker-empty-diff-retry");
    await app.waitUntil(() => app.shows("id:walkthrough-blocker-empty-diff-retry-tooltip"), { timeout: 2000 });
  });
});
