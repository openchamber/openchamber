import { open } from "nsh/test";
import type { App, OpenOptions } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";

export function openUnit(unit: string, options: Omit<OpenOptions, "host"> = {}, params: Record<string, string> = {}): Promise<App> {
  return open("../../harness/Harness.tsx", {
    platform: "macos",
    width: 1280,
    height: 800,
    ...options,
    host: { params: { ...params, unit } },
  });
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
