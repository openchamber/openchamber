import { appInfo } from "nsh";
import { Application } from "nsh/desktop";
import { DesktopNative } from "openchamber-native";
import { z } from "zod";

import type { DesktopShell } from "./shell";

const checkResult = z.object({ available: z.boolean(), version: z.string().nullable(), installBlocked: z.string().optional() });

const log = (line: string) => {
  DesktopNative.probeLog(line);
};

export async function runUpdaterProbe(shell: DesktopShell): Promise<void> {
  log(`started ${appInfo().version ?? ""}`);
  try {
    const result = checkResult.parse(await shell.updater.check(null));
    if (!result.available || !result.version) {
      log("none");
      Application.quit();
      return;
    }
    log(`offered ${result.version}${result.installBlocked ? ` blocked ${result.installBlocked}` : ""}`);
    await shell.updater.download();
    log("downloaded");
    log("installing");
    await shell.restart();
  } catch (error) {
    log(`error ${error instanceof Error ? error.message : String(error)}`);
    Application.quit();
  }
}
