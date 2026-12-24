import { signal, untracked } from "nsh";
import type { Accessor } from "nsh";

import type { UpdateInfo } from "@/lib/desktop";
import { captureRuntimeInstance } from "@/lib/runtime-switch";
import { installWebUpdate, waitForUpdateApplied } from "@/lib/web-update";

import { t } from "../lib/i18n";

type WebUpdateState = "idle" | "updating" | "restarting" | "reconnecting" | "error" | "failed";
type WebUpdate = {
  webState: WebUpdateState;
  webError: string | null;
  unwritableDirectory?: string;
  stillRunningVersion?: string;
};

const IDLE_WEB_UPDATE: WebUpdate = { webState: "idle", webError: null };
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function webUpdate(info: Accessor<UpdateInfo | null>, onApplied: () => void) {
  const state = signal<WebUpdate>(IDLE_WEB_UPDATE);
  let run = 0;
  const start = async () => {
    const mine = ++run;
    const current = captureRuntimeInstance();
    const live = () => mine === run && current();
    const previousVersion = untracked(info)?.currentVersion;
    state.set({ webState: "updating", webError: null });
    const result = await installWebUpdate();
    if (!live()) return;
    if (!result.success) {
      state.set({ webState: "error", webError: result.error || t("updateDialog.error.updateFailed"), unwritableDirectory: result.unwritableDirectory ?? undefined });
      return;
    }
    if (result.autoRestart) {
      state.set({ webState: "restarting", webError: null });
      await pause(2000);
      if (!live()) return;
    }
    state.set({ webState: "reconnecting", webError: null });
    const applied = await waitForUpdateApplied(result.target, previousVersion);
    if (!live()) return;
    if (applied.status === "applied") {
      onApplied();
    } else if (applied.status === "install-failed" || applied.status === "unchanged") {
      state.set({ webState: "failed", webError: null, stillRunningVersion: applied.currentVersion || previousVersion || "" });
    } else {
      state.set({ webState: "error", webError: applied.status === "failed" ? applied.error : t("updateDialog.error.takingLonger") });
    }
  };
  const reset = () => {
    run += 1;
    state.set(IDLE_WEB_UPDATE);
  };
  return { state, start, reset };
}
