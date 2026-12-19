import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { COMMAND, DIRECTORY, FAILED, FINISHED, NOTICE, SESSION, SHELL, SHELL_DIRECTORY, UNIT } from "../../src/ui/background-shell-tool-part-content.states";
import reactDark from "../../units/background-shell-tool-part-content/react.dark.layout.json";
import reactLight from "../../units/background-shell-tool-part-content/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const id = (name: string) => `id:${UNIT}-${name}`;
const open = (state: string) => openUnit(`${UNIT}-${state}`);
const stopped = "Stopped by you. The agent was told this was your stop, not a failure.";
const read = `read:${SHELL}:${SHELL_DIRECTORY}`;
const stop = `stop:${SESSION}:${DIRECTORY}:${SHELL}:${SHELL_DIRECTORY}:${COMMAND}`;

const text = (app: Awaited<ReturnType<typeof open>>) => app.texts().join("\n");

describe("BackgroundShellToolPartContent", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the unknown shell row matches React, ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
      const expected = react.nodes.find((node: { testID: string | null }) => node.testID === UNIT);
      expect(expected).toBeDefined();
      expectReactBox({ id: expected?.testID, height: app.layout(`id:${UNIT}`)?.height, fill: app.viewStyle(`id:${UNIT}`)?.backgroundColor ?? null }, { id: expected?.testID, height: expected?.bounds.height, fill: expected?.background });
      expect(react.nodes.some((node: { text: string | null }) => node.text === "in background")).toBe(true);
      expect(app.texts()).toContain("in background");
    });
  }

  test("an unknown command shows the user notice without instructions or output polling", async () => {
    const app = await open("unknown-expanded");
    expect(text(app)).toContain(NOTICE);
    expect(text(app)).not.toContain("You will be notified automatically");
    expect(probeCount(app, read)).toBe(0);
    expect(app.count(id("stop"))).toBe(0);
  });

  test("only the expanded running call acquires its own shell's output and releases it on collapse", async () => {
    const app = await open("running");
    expect(probeCount(app, read)).toBe(0);
    expect(app.accessibility(id("header"))?.role).toBe("button");
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    expect(probeCount(app, "toggle:prt_shell_fixture")).toBe(1);
    expect(probeCount(app, read)).toBe(1);
    await app.waitUntil(() => text(app).includes("Tests are starting"));
    expect(text(app)).toContain("Building the fixture");
    await app.press(id("header"));
    expect(probeCount(app, `release:${SHELL}:${SHELL_DIRECTORY}`)).toBe(1);
  });

  test("the shell's completion wins over the running index, and final output distinguishes success, error, and a user stop", async () => {
    const success = await open("finished");
    expect(probeCount(success, read)).toBe(0);
    expect(success.count(id("stop"))).toBe(0);
    expect(text(success)).toContain(FINISHED);
    const failure = await open("failed");
    expect(text(failure)).toContain(FAILED);
    expect(text(failure)).toContain("exited (2)");
    const cancelled = await open("stopped");
    expect(text(cancelled)).toContain(stopped);
    expect(text(cancelled)).not.toContain(FAILED);
    const noReportYet = await open("stopped-awaiting-completion");
    expect(text(noReportYet)).toContain(stopped);
    expect(noReportYet.count(id("stop"))).toBe(0);
  });

  test("Stop addresses the command's own directory and hides once requested", async () => {
    const app = await open("stop-pending");
    expect(app.accessibility(id("stop"))?.role).toBe("button");
    expect(app.accessibility(id("stop"))?.label).toBe("Stop command");
    await app.keyboard.press("tab");
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    expect(probeCount(app, stop)).toBe(1);
    expect(app.count(id("stop"))).toBe(0);
    const otherStop = await open("foreground-stop");
    expect(otherStop.count(id("stop"))).toBe(0);
    expect(probeCount(otherStop, stop)).toBe(0);
  });

  test("a failed stop announces the failure and restores the action for retry", async () => {
    const app = await open("stop-fails");
    await app.press(id("stop"));
    expect(probeCount(app, stop)).toBe(1);
    expect(app.accessibility(id("stop"))?.label).toBe("Stop command");
    expect(text(app)).toContain("Couldn't stop the command");
    await app.press(id("stop"));
    expect(probeCount(app, stop)).toBe(2);
  });

  test("a successful stop releases live output and replaces it with the cancellation notice", async () => {
    const app = await open("running-expanded");
    await app.press(id("stop"));
    expect(probeCount(app, stop)).toBe(1);
    expect(probeCount(app, `release:${SHELL}:${SHELL_DIRECTORY}`)).toBe(1);
    expect(app.count(id("stop"))).toBe(0);
    expect(text(app)).toContain(stopped);
    expect(text(app)).not.toContain("Building the fixture");
  });
});
