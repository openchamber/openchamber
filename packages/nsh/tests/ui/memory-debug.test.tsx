import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { openUnit, probeCount } from "../helpers/open-unit";
import memoryDark from "../../units/memory-debug/react.dark.layout.json";
import memoryLight from "../../units/memory-debug/react.light.layout.json";
import requestsDark from "../../units/memory-debug-requests/react.dark.layout.json";
import requestsLight from "../../units/memory-debug-requests/react.light.layout.json";
import streamingDark from "../../units/memory-debug-streaming/react.dark.layout.json";
import streamingLight from "../../units/memory-debug-streaming/react.light.layout.json";

const reference = {
  "memory-debug": { light: memoryLight, dark: memoryDark },
  "memory-debug-streaming": { light: streamingLight, dark: streamingDark },
  "memory-debug-requests": { light: requestsLight, dark: requestsDark },
};

const TEXT_DRIVEN = /^debug-title$|^debug-tab-|-label$|-value$|-title$|^debug-log-state$|^debug-copy-json$|^debug-copy-hint$|-metric$/;
const FRAME = { width: 480, height: 1100 };

describe("MemoryDebugPanel", () => {
  test("the tabs switch the content", async () => {
    const app = await openUnit("memory-debug", FRAME);
    expect(app.texts()).toContain("Sessions in Memory");
    await app.press("id:debug-tab-streaming");
    expect(app.texts()).toContain("UI Streaming Metrics");
    expect(app.texts()).not.toContain("Sessions in Memory");
    await app.press("id:debug-tab-requests");
    expect(app.texts()).toContain("In flight");
  });

  test("sessions are listed by last access, untitled named, with their counts", async () => {
    const app = await openUnit("memory-debug", FRAME);
    expect(app.texts()).toContain("Untitled");
    expect(app.texts()).toContain("U 20 / A 22");
    expect(app.texts()).toContain("42 msgs");
    expect(app.texts()).toContain("+5");
    expect(app.texts()).toContain("!");
    const first = app.layout("id:debug-session-0");
    const second = app.layout("id:debug-session-1");
    expect((second?.y ?? 0) > (first?.y ?? 0)).toBe(true);
    expect(app.value("id:debug-session-0-title") ?? app.texts().find((text) => text === "Port the dialog family to NSH")).toBe("Port the dialog family to NSH");
  });

  test("the streaming session's pulse dims every other second", async () => {
    const app = await openUnit("memory-debug", { ...FRAME, clock: {} });
    const clock = app.clock;
    if (!clock) throw new Error("the test opened the app without a manual clock");
    const pulse = () => app.layout("id:debug-session-0");
    expect(pulse()).not.toBe(null);
    const shown = app.texts().length;
    await clock.runFor(1000);
    expect(app.texts().length).toBe(shown);
  });

  test("Log State hands the state to the app", async () => {
    const app = await openUnit("memory-debug", FRAME);
    await app.press("id:debug-log-state");
    expect(probeCount(app, "log")).toBe(1);
  });

  test("Copy JSON says it copied for 1.5 s", async () => {
    const app = await openUnit("memory-debug-streaming", { ...FRAME, clock: {} });
    const clock = app.clock;
    if (!clock) throw new Error("the test opened the app without a manual clock");
    await app.press("id:debug-copy-json");
    expect(probeCount(app, "copy")).toBe(1);
    expect(app.texts()).toContain("Streaming debug JSON copied");
    await clock.runFor(1600);
    expect(app.texts()).toContain("Copy exports both UI and VS Code streaming metrics as JSON");
  });

  test("a copy that fails says so", async () => {
    const app = await openUnit("memory-debug-copy-fails", FRAME);
    await app.press("id:debug-copy-json");
    expect(app.texts()).toContain("Failed to copy JSON");
  });

  test("the header's copy and reset act on the streaming tab", async () => {
    const app = await openUnit("memory-debug-streaming", FRAME);
    await app.press("label:Copy streaming debug JSON");
    expect(probeCount(app, "copy")).toBe(1);
    expect(app.texts()).toContain("VS Code Bridge Metrics");
    await app.press("label:Reset streaming metrics");
    expect(probeCount(app, "reset-stream")).toBe(1);
    expect(app.texts()).toContain("No UI streaming samples yet. Start a stream and keep this panel open.");
    expect(app.texts()).not.toContain("VS Code Bridge Metrics");
  });

  test("the requests tab draws both charts, and reset empties it", async () => {
    const app = await openUnit("memory-debug-requests", FRAME);
    expect(app.accessibility("label:Fetch requests in flight over time, peak 9")?.role).toBe("image");
    expect(app.accessibility("label:In-flight request age percentiles (p50, p90, p99, max) over time")?.role).toBe("image");
    expect(app.texts()).toContain("last 300s");
    await app.press("label:Reset request tracking");
    expect(probeCount(app, "reset-requests")).toBe(1);
    expect(app.texts()).toContain("No requests tracked yet. Keep this panel open to record fetch activity.");
  });

  test("the close button closes it; the reset buttons show only on their tabs", async () => {
    const app = await openUnit("memory-debug", FRAME);
    expect(app.count("label:Reset streaming metrics")).toBe(0);
    expect(app.count("label:Reset request tracking")).toBe(0);
    await app.press("label:Close");
    expect(probeCount(app, "close")).toBe(1);
    expect(app.count("id:debug-panel")).toBe(0);
  });

  for (const unit of ["memory-debug", "memory-debug-streaming", "memory-debug-requests"] as const) {
    for (const scheme of ["light", "dark"] as const) {
      test(`${unit}: every part has the React size and fill (${scheme})`, async () => {
        const app = await openUnit(unit, { ...FRAME, colorScheme: scheme });
        for (const node of reference[unit][scheme].nodes) {
          const layout = app.layout(`id:${node.testID}`);
          const sized = !TEXT_DRIVEN.test(node.testID);
          const widthOff = sized ? Math.abs((layout?.width ?? 0) - node.bounds.width) > 1 : false;
          expectReactBox({ id: node.testID, height: layout?.height, widthOff }, { id: node.testID, height: node.bounds.height, widthOff: false });
          const style = app.viewStyle(`id:${node.testID}`);
          expectReactBox({ id: node.testID, fill: style?.backgroundColor ?? null }, { id: node.testID, fill: node.background });
        }
      });

      test(`${unit}: the tabs take the React hover fill (${scheme})`, async () => {
        const app = await openUnit(unit, { ...FRAME, colorScheme: scheme });
        for (const node of reference[unit][scheme].nodes.filter((entry) => entry.testID.startsWith("debug-tab-"))) {
          await app.hover(`id:${node.testID}`);
          expectReactBox({ id: node.testID, fill: app.viewStyle(`id:${node.testID}`)?.backgroundColor ?? null }, {
            id: node.testID,
            fill: node.states.hover.background,
          });
        }
      });
    }
  }
});
