import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { toolPathRenderingStates } from "../../src/ui/tool-path-rendering.states";
import reactDark from "../../units/tool-path-rendering/react.dark.layout.json";
import reactLight from "../../units/tool-path-rendering/react.light.layout.json";
import { expectHeightsAndFills } from "../helpers/reference-a";
import { openUnit } from "../helpers/open-unit";

const UNIT = "tool-path-rendering";
const states = [...toolPathRenderingStates];

describe("renderPathLikeGitChanges and renderAnimatedPathWithIcon", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
      await app.wait(400);
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
      expectHeightsAndFills(app, react);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(UNIT);
    await app.wait(400);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("splits a path into its folder and its name, keeping an absolute root apart", async () => {
    const app = await openUnit(UNIT);
    const texts = app.texts();
    expect(texts).toContain("workspace/openchamber/src/lib");
    expect(texts).toContain("src/lib");
    expect(texts).toContain("/path-utils.ts");
    expect(app.count("id:tool-path-git-absolute-root")).toBe(1);
    expect(app.count("id:tool-path-git-relative-root")).toBe(0);
    expect(app.count("id:tool-path-git-name-dir")).toBe(0);
    expect(app.count("id:tool-path-animated-absolute-root")).toBe(1);
    expect(app.count("id:tool-path-animated-relative-slash")).toBe(1);
  });

  test("a file icon shows only when asked for", async () => {
    const app = await openUnit(UNIT);
    expect(app.count("id:tool-path-animated-relative-icon")).toBe(1);
    expect(app.count("id:tool-path-animated-no-icon-icon")).toBe(0);
    expect(app.count("id:tool-path-animated-name-no-icon-icon")).toBe(0);
  });

  test("a growing path takes the row, a fixed one keeps its own width", async () => {
    const app = await openUnit(UNIT);
    expect(app.layout("id:tool-path-git-relative")?.width).toBe(360);
    expect(app.layout("id:tool-path-git-fixed")?.width ?? 360).toBeLessThan(360);
  });

  test("an animated name ends up showing the whole name", async () => {
    const app = await openUnit(UNIT);
    await app.waitUntil(() => app.texts().includes("index.css"));
    await app.waitUntil(() => app.texts().includes("Dockerfile"));
  });

  test("a name without a folder has no folder, root or slash, and a fixed one keeps its own width", async () => {
    const app = await openUnit(UNIT);
    for (const id of ["tool-path-git-name", "tool-path-git-name-fixed", "tool-path-animated-name", "tool-path-animated-name-generating"]) {
      expect({ id, parts: ["dir", "root", "slash"].map((part) => app.count(`id:${id}-${part}`)) }).toEqual({ id, parts: [0, 0, 0] });
    }
    expect(app.layout("id:tool-path-git-name-fixed")?.width ?? 360).toBeLessThan(360);
    expect(app.texts()).toContain("README.md");
  });
});
