import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { renderFileToolbarPathStates } from "../../src/ui/render-file-toolbar-path.states";
import reactDark from "../../units/render-file-toolbar-path/react.dark.layout.json";
import reactLight from "../../units/render-file-toolbar-path/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

describe("renderFileToolbarPath", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height, ${scheme}`, async () => {
      const app = await openUnit("render-file-toolbar-path", { colorScheme: scheme });
      for (const { id } of renderFileToolbarPathStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) continue;
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height }, { id, height: expected.bounds.height });
      }
    });
  }

  test("a press copies the path once without announcing", async () => {
    const app = await openUnit("render-file-toolbar-path");
    await app.press("id:render-file-toolbar-path-copies");
    expect(probeCount(app, "render-file-toolbar-path-copies:copy:false")).toBe(1);
    expect(app.accessibility("id:render-file-toolbar-path-copies")?.label).toBe("Copy file path");
  });

  test("a hidden or plain path offers no copy button", async () => {
    const app = await openUnit("render-file-toolbar-path");
    expect(app.count("id:render-file-toolbar-path-hidden")).toBe(0);
    expect(app.accessibility("id:render-file-toolbar-path-plain")?.role === "button").toBe(false);
  });
});
