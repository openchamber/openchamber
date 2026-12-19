import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { gitViewStates } from "../../src/ui/git-view.states";
import reactDark from "../../units/git-view/react.dark.layout.json";
import reactLight from "../../units/git-view/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...gitViewStates];

describe("GitView", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("git-view", { colorScheme: scheme, width: 480, height: 2400 });
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id)!;
        expect(expected).toBeDefined();
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("git-view", { width: 480, height: 2400 });
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("retry replaces the worktree error with repository checking", async () => {
    const app = await openUnit("git-view", { width: 480, height: 2400 });
    const retry = "id:git-view-worktree-error-retry";
    expect(app.accessibility(retry)?.role).toBe("button");
    expect(app.accessibility(retry)?.name).toBe("Retry");
    expect(app.accessibility(retry)?.disabled).toBe(false);
    await app.press(retry);
    await app.waitUntil(() => probeCount(app, "git-view-worktree-error:retry") === 1);
    await app.waitFor(retry, { state: "gone" });
  });
});
