import { runBackgroundNetworkTask } from "@/lib/background-network";
import { opencodeClient } from "@/lib/opencode/client";
import { refreshBackgroundImages } from "@/sync/background-images";
import { directoriesWithRunningShells, refreshBackgroundShells } from "@/sync/background-shells";
import { retry } from "@/sync/retry";

export async function readRunningShells(directory: string): Promise<void> {
  await retry(() => runBackgroundNetworkTask(() => refreshBackgroundShells(directory, (path) => opencodeClient.listRunningShells(path))))
    .catch((error) => console.warn(`[background-work] could not read the commands running in ${directory}`, error));
}

export async function rereadKnownShells(): Promise<void> {
  await Promise.all(directoriesWithRunningShells().map(readRunningShells));
}

export function readRunningImages(): void {
  void runBackgroundNetworkTask(() => refreshBackgroundImages(() => opencodeClient.listRunningImageJobs())).catch(() => undefined);
}
