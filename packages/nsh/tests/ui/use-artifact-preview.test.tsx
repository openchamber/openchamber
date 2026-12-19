import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import reactDark from "../../units/use-artifact-preview/react.dark.layout.json";
import reactLight from "../../units/use-artifact-preview/react.light.layout.json";
import { USE_ARTIFACT_PREVIEW_ERROR, useArtifactPreviewStates } from "../../src/ui/use-artifact-preview.states";
import { openUnit, probeCount } from "../helpers/open-unit";

describe("useArtifactPreview", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every scenario has React's height, ${scheme}`, async () => {
      const app = await openUnit("use-artifact-preview", { colorScheme: scheme });
      for (const { id } of useArtifactPreviewStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) continue;
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height }, { id, height: expected.bounds.height });
      }
    });
  }

  test("a read failure names the file, shows the error and retries once", async () => {
    const app = await openUnit("use-artifact-preview");
    const texts = app.texts().join("\n");
    expect(texts).toContain("report.bin");
    expect(texts).toContain(USE_ARTIFACT_PREVIEW_ERROR);
    await app.press("text:Retry");
    expect(probeCount(app, "use-artifact-preview-error:reload")).toBe(1);
  });
});
