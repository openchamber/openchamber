import { describe, expect, test } from "nsh/test";

import { changedPathLabelStates } from "../../src/ui/changed-path-label.states";
import reactDark from "../../units/changed-path-label/react.dark.layout.json";
import reactLight from "../../units/changed-path-label/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";

const reference = { light: reactLight, dark: reactDark };

describe("ChangedPathLabel", () => {
  test("keeps the original path parts, separators and order", async () => {
    const app = await openUnit("changed-path-label");
    expect(app.texts()).toEqual([
      "README.md",
      "src/components", "/label.tsx",
      "label.tsx", "src/components",
      "src/components/old-label.tsx", "→", "label.tsx",
      "src/legacy/old-label.tsx", "→", "label.tsx", "src/components",
      "packages/workspace/integrations/experimental/legacy-settings/old-config.ts", "→",
      "packages/workspace/integrations/production/runtime-settings", "/config.ts",
      "مستندات/src", "/ملف-report.ts",
    ]);
  });

  test("shows the full original path or rename in the hover title", async () => {
    const app = await openUnit("changed-path-label", { platform: "linux", clock: {} });
    const labels = app.texts();
    let previousTooltip: string | undefined;
    for (const { id, props: { from, path } } of changedPathLabelStates) {
      const title = from ? `${from} → ${path}` : path;
      const tooltip = `id:${id}-title`;
      expect(app.shows(tooltip)).toBe(false);
      await app.hover(`id:${id}`);
      await app.waitFor(`${tooltip} >> text:${title}`);
      if (previousTooltip) await app.waitFor(previousTooltip, { state: "gone" });
      expect(app.texts().filter((text) => text === title)).toHaveLength(
        labels.filter((text) => text === title).length + 1,
      );
      previousTooltip = tooltip;
    }
  });

  test("keeps the path row left to right inside the RTL frame", async () => {
    const app = await openUnit("changed-path-label");
    const frame = app.layout("id:mixed-direction-frame")!;
    const directory = app.layout("id:mixed-direction >> text:مستندات/src")!;
    const filename = app.layout("id:mixed-direction >> text:/ملف-report.ts")!;
    expect(directory.x).toBe(frame.x);
    expect(filename.x).toBeGreaterThan(directory.x);
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`matches the React row heights and fills (${scheme})`, async () => {
      const app = await openUnit("changed-path-label", { colorScheme: scheme });
      expectReferenceBoxes(app, reference[scheme]);
    });
  }
});
