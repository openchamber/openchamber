import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { openUnit, probeCount } from "../helpers/open-unit";
import { STATUS_PAYLOAD_KEY } from "../../harness/fixtures/opencode-status";
import { HEAP_SNAPSHOT_PATH, STATUS_TEXT } from "../../src/ui/opencode-status/opencode-status.states";
import heapDark from "../../units/heap-snapshot/react.dark.layout.json";
import heapLight from "../../units/heap-snapshot/react.light.layout.json";
import statusDark from "../../units/status-dialog/react.dark.layout.json";
import statusLight from "../../units/status-dialog/react.light.layout.json";
import emptyDark from "../../units/status-dialog-empty/react.dark.layout.json";
import emptyLight from "../../units/status-dialog-empty/react.light.layout.json";

const reference = {
  "heap-snapshot": { light: heapLight, dark: heapDark },
  "status-dialog": { light: statusLight, dark: statusDark },
  "status-dialog-empty": { light: emptyLight, dark: emptyDark },
};

const SIZED = ["status-popup", "status-actions", "status-log", "status-log-text", "status-snapshot", "heap-idle", "heap-writing", "heap-written", "heap-failed"];

describe("OpenCode status dialog", () => {
  test("is the diagnostic timeline dialog, showing the log", async () => {
    const app = await openUnit("status-dialog", { width: 800, height: 640 });
    expect(app.accessibility("role:dialog")?.name).toBe("Diagnostic timeline");
    expect(app.texts()).toContain(STATUS_TEXT);
    expect(app.layout("id:status-popup")?.width).toBe(672);
  });

  test("Copy and Download log hand the log text to the app", async () => {
    const app = await openUnit("status-dialog");
    await app.press("text:Copy");
    expect(probeCount(app, "copy")).toBe(1);
    expect(app.storage()[STATUS_PAYLOAD_KEY]).toBe(STATUS_TEXT);
    await app.press("text:Download log");
    expect(probeCount(app, "download")).toBe(1);
  });

  test("without a log it says No data. and its actions are disabled", async () => {
    const app = await openUnit("status-dialog-empty");
    expect(app.texts()).toContain("No data.");
    expect(app.accessibility("id:status-copy")?.disabled).toBe(true);
    expect(app.accessibility("id:status-download")?.disabled).toBe(true);
    await expect(app.press("id:status-copy")).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, "copy")).toBe(0);
  });

  test("the snapshot button asks the app to write one, and is disabled while it writes", async () => {
    const app = await openUnit("status-dialog");
    await app.press("text:Save OpenCode memory snapshot");
    expect(probeCount(app, "write")).toBe(1);
    expect(app.texts()).toContain("Writing the snapshot. OpenCode pauses until it's done.");
    expect(app.enabled("text:Save OpenCode memory snapshot")).toBe(false);
  });

  test("the close button and Escape close it", async () => {
    const app = await openUnit("status-dialog");
    await app.press("label:Close");
    expect(probeCount(app, "close")).toBe(1);
    const again = await openUnit("status-dialog");
    await again.keyboard.press("escape");
    expect(probeCount(again, "close")).toBe(1);
  });
});

describe("OpenCode heap snapshot", () => {
  test("each state says what it is", async () => {
    const app = await openUnit("heap-snapshot");
    const texts = app.texts();
    expect(texts).toContain("For memory reports. The file can hold API keys, prompts and file contents, so share it privately.");
    expect(texts).toContain("Writing the snapshot. OpenCode pauses until it's done.");
    expect(texts).toContain(`Saved to ${HEAP_SNAPSHOT_PATH}`);
    expect(texts).toContain("OpenCode couldn't write the snapshot.");
    expect(app.enabled("id:heap-writing-action")).toBe(false);
    expect(app.enabled("id:heap-failed-action")).toBe(true);
  });

  test("a failure reads in the destructive color", async () => {
    const app = await openUnit("heap-snapshot");
    const failed = heapLight.nodes.find((node) => node.testID === "heap-failed-status");
    expect(app.spanStyle("text:OpenCode couldn't write the snapshot.").color).toBe(failed?.color);
  });

  test("a written snapshot offers Copy path away from the desktop app, and hands over the path", async () => {
    const app = await openUnit("heap-snapshot");
    await app.press("id:heap-written-path");
    expect(probeCount(app, "copy-path:heap-written")).toBe(1);
    expect(app.storage()[STATUS_PAYLOAD_KEY]).toBe(HEAP_SNAPSHOT_PATH);
  });

  test("in the desktop app it offers Show in folder instead", async () => {
    const app = await openUnit("heap-snapshot-local");
    expect(app.count("text:Copy path")).toBe(0);
    await app.press("text:Show in folder");
    expect(probeCount(app, "reveal")).toBe(1);
    expect(app.storage()[STATUS_PAYLOAD_KEY]).toBe(HEAP_SNAPSHOT_PATH);
  });

  test("writing again reports the press and shows the spinner state", async () => {
    const app = await openUnit("heap-snapshot");
    await app.press("id:heap-failed-action");
    expect(probeCount(app, "write:heap-failed")).toBe(1);
    expect(app.enabled("id:heap-failed-action")).toBe(false);
  });
});

for (const unit of ["heap-snapshot", "status-dialog", "status-dialog-empty"] as const) {
  for (const scheme of ["light", "dark"] as const) {
    test(`${unit}: every part has the React height and fill (${scheme})`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme, width: 800, height: 640 });
      for (const node of reference[unit][scheme].nodes) {
        const layout = app.layout(`id:${node.testID}`);
        const sized = SIZED.includes(node.testID);
        expectReactBox({ id: node.testID, height: layout?.height, width: sized ? layout?.width : null }, {
          id: node.testID,
          height: node.bounds.height,
          width: sized ? node.bounds.width : null,
        });
        const style = app.viewStyle(`id:${node.testID}`);
        expect({ id: node.testID, fill: style?.backgroundColor ?? null, opacity: style?.effectiveOpacity }).toEqual({
          id: node.testID,
          fill: node.background,
          opacity: node.effectiveOpacity,
        });
      }
    });
  }
}
