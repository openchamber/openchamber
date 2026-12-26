import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import reactDark from "../../units/source-board-checks-dialog/react.dark.layout.json";
import reactLight from "../../units/source-board-checks-dialog/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";

const id = (state: string) => `source-board-checks-dialog-${state}`;
const open = (state: string) => openUnit("source-board-checks-dialog", {}, { state: id(state) });
const passed = () => t("references.picker.preview.checksPassed");
const incomplete = () => t("sourceBoard.checks.incomplete");

describe("SourceBoardChecksDialog", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the open dialog matches React's surface and texts in ${scheme}`, async () => {
      const app = await openUnit("source-board-checks-dialog", { colorScheme: scheme });
      const selected = id("base");
      const node = react.nodes.find((item: { testID: string | null }) => item.testID === selected);
      expect(node).toBeDefined();
      if (!node) return;
      expectReactBox({ id: selected, height: app.layout(`id:${selected}`)?.height }, { id: selected, height: node.bounds.height });
      expectReactBox({ id: selected, fill: app.viewStyle(`id:${selected}`)?.backgroundColor ?? null }, {
        id: selected, fill: node.background,
      });
      expectReactTexts(app, react.nodes);
    });
  }

  test("is 640 px wide and leaves 16 px on each side of a narrow window", async () => {
    const app = await openUnit("source-board-checks-dialog");
    const width = () => app.layout(`id:${id("base")}`)?.width;
    expect(width()).toBe(640);
    await app.setViewport(500, 700);
    expect(width()).toBe(468);
  });

  test("a pending status becomes passed in the same dialog and stops refreshing", async () => {
    const app = await open("running");
    expect(app.texts()).toContain(t("references.picker.preview.checksPending", { pending: 1, total: 2 }));
    expect(app.texts()).toContain("build");
    expect(app.texts()).toContain("ci/hardware");
    expect(probeCount(app, "schedule:35000")).toBe(1);
    expect(probeCount(app, "ensure:repo-1:41:acme/app:true:true")).toBe(1);
    await app.keyboard.press("f9");
    expect(app.texts()).toContain(passed());
    expect(app.texts()).toContain("ci/hardware");
    expect(probeCount(app, "unschedule")).toBe(1);
  });

  test("an incomplete fetch keeps refreshing until a complete result passes", async () => {
    const app = await open("partial-then-success");
    await app.keyboard.press("f9");
    expect(app.texts()).toContain(incomplete());
    expect(app.texts()).toContain("build");
    expect(app.texts()).not.toContain("ci/hardware");
    expect(probeCount(app, "unschedule")).toBe(0);
    await app.keyboard.press("f9");
    expect(app.texts()).toContain(passed());
    expect(app.texts()).toContain("ci/hardware");
    expect(app.texts()).not.toContain(incomplete());
    expect(probeCount(app, "unschedule")).toBe(1);
  });

  test("an answered null result is incomplete, not loading or empty", async () => {
    const app = await open("no-result");
    expect(app.texts()).toContain(incomplete());
    expect(app.count(`id:${id("no-result")}-loading`)).toBe(0);
    expect(app.texts()).not.toContain(t("sourceBoard.checks.empty"));
    expect(probeCount(app, "schedule:35000")).toBe(1);
  });

  test("statuses only are still listed", async () => {
    const app = await open("only-status");
    expect(app.texts()).toContain("ci/hardware");
    expect(app.texts()).not.toContain(t("sourceBoard.checks.empty"));
  });

  test("the attach action delivers all runs and is only offered with a failure and a handler", async () => {
    const app = await open("failure");
    const attach = `id:${id("failure")}-attach`;
    expect(app.accessibility(attach)?.name).toBe(t("gitView.pr.actions.resolveFailedChecks"));
    await app.press(attach);
    expect(probeCount(app, "attach:12,failure")).toBe(1);
    const noHandler = await open("failure-no-attach");
    expect(noHandler.count(`id:${id("failure-no-attach")}-attach`)).toBe(0);
  });

  test("Escape closes the dialog and releases a running refresh", async () => {
    const app = await open("running");
    await app.keyboard.press("escape");
    expect(app.count("role:dialog")).toBe(0);
    expect(probeCount(app, "open:false")).toBe(1);
    expect(probeCount(app, "unschedule")).toBe(1);
  });
});
