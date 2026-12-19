import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { RUN_FRAME, RUN_PROMPT } from "../../src/ui/run-overview.states";
import reactDark from "../../units/run-overview/react.dark.layout.json";
import reactLight from "../../units/run-overview/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const frame = { width: RUN_FRAME.width, height: RUN_FRAME.height };
const behavior = () => openUnit("run-overview", frame, { behavior: "true" });

describe("RunOverview", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`a missing run is drawn where React draws it, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("run-overview", { ...frame, colorScheme: scheme });
      const expected = react.nodes.find((node: { testID: string | null }) => node.testID === "run-overview-missing");
      if (!expected) {
        expect(app.count("id:run-overview-missing")).toBe(0);
        return;
      }
      expectReactBox({ id: expected?.testID, height: app.layout("id:run-overview-missing")?.height, fill: app.viewStyle("id:run-overview-missing")?.backgroundColor ?? null }, {
        id: expected?.testID, height: expected.bounds.height, fill: expected.background,
      });
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("run-overview", frame);
    const texts = app.texts().join("\n");
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("a run that is gone says so and offers the way back", async () => {
    const app = await openUnit("run-overview", frame);
    expect(app.texts()).toContain(t("multirun.overview.missing"));
    expect(app.texts()).toContain(t("header.mainSurface.backToChat"));
  });

  test("the run shows its title, lane count, worktrees and progress", async () => {
    const app = await behavior();
    const texts = app.texts().join("\n");
    expect(texts).toContain("Lock the cache before the read");
    expect(texts).toContain(t("multirun.overview.meta.runsPlural", { count: 3 }));
    expect(texts).toContain(t("multirun.overview.meta.worktrees"));
    expect(texts).toContain(t("multirun.overview.meta.progress", { done: 2, total: 3 }));
    expect(texts).toContain(RUN_PROMPT);
  });

  test("fuse opens the fusion bar with both finished lanes, and starts the fusion once", async () => {
    const app = await behavior();
    await app.press("id:run-overview-fuse");
    expect(app.texts()).toContain(t("multirun.overview.fuse.selected", { count: 2, total: 2 }));
    await app.press("id:run-overview-fuse-start");
    await app.waitUntil(() => probeCount(app, "run:fuse:lane-a,lane-b") === 1);
  });

  test("cancel leaves the fusion bar without fusing", async () => {
    const app = await behavior();
    await app.press("id:run-overview-fuse");
    await app.press("id:run-overview-fuse-cancel");
    expect(app.count("id:run-overview-fuse")).toBe(1);
    expect((app.storage().__probe__ ?? "").includes("run:fuse:")).toBe(false);
  });

  test("the title renames the run on submit", async () => {
    const app = await behavior();
    await app.press("id:run-overview-title");
    await app.waitFor("id:run-overview-rename");
    await app.type("id:run-overview-rename", " now");
    await app.submit("id:run-overview-rename");
    await app.waitUntil(() => probeCount(app, "run:rename:Lock the cache before the read now") === 1);
  });

  test("archive archives the run once", async () => {
    const app = await behavior();
    expect(app.accessibility("id:run-overview-archive")?.name).toBe(t("multirun.overview.archive.action"));
    await app.press("id:run-overview-archive");
    await app.waitUntil(() => probeCount(app, "run:archive") === 1);
  });
});
