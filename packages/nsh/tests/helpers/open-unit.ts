import { expect, open } from "nsh/test";
import type { App, OpenOptions } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";

export async function openUnit(unit: string, options: Omit<OpenOptions, "host"> = {}, params: Record<string, string> = {}): Promise<App> {
  const app = await open("../../harness/Harness.tsx", {
    platform: "macos",
    width: 1280,
    height: 800,
    ...options,
    host: { params: { ...params, unit } },
  });
  // Headless layout queries omit offscreen rows. Keep explicit viewport tests at their requested size.
  if (options.height === undefined && options.width === undefined && app.count("id:fixture") === 1) {
    const frame = app.layout("id:fixture");
    if (frame && frame.height > 800) await app.setViewport(1280, Math.ceil(frame.height));
  }
  return app;
}

export function probeCount(app: App, name: string): number {
  const recorded = app.storage()[PROBE_KEY] ?? "";
  return recorded.split("\n").filter((call) => call === name).length;
}

/** Whether the app runs headless, where an input keeps no caret of its own:
 * `setSelection` is not kept and `insertText` appends at the end. */
export function headless(app: App): boolean {
  try {
    app.workCounts();
    return true;
  } catch {
    return false;
  }
}

/** Presses a control that is disabled, which the test host refuses. */
export async function pressDisabled(app: App, selector: string): Promise<void> {
  expect(app.enabled(selector)).toBe(false);
  await expect(app.press(selector)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
}
