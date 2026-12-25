import { effect, untracked } from "nsh";

import { opencodeClient } from "@/lib/opencode/client";
import { isChatDirectoryPath } from "@/lib/chatDirectoryRoots";
import { normalizePath } from "@/lib/pathNormalization";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { isDirectoryUnknown, useDirectoryStore } from "@/stores/useDirectoryStore";
import { indexedBlockingRequestDirectories } from "@/sync/global-blocking-requests";
import {
  CHAT_LOCATION_RELEASE_DELAY_MS,
  createRealLocationRelease,
  directoryUse,
  isWorktreeDirectory,
  PROJECT_LOCATION_RELEASE_DELAY_MS,
  WORKTREE_LOCATION_RELEASE_DELAY_MS,
  type DirectoryUse,
} from "@/sync/location-release";
import { subscribeSessionAssistSettled } from "@/sync/pending-session-assists";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { getSyncChildStores } from "@/sync/sync-refs";
import { isDirectoryExternallyViewed } from "@/sync/viewed-sessions";

import { select } from "../state/bind";

function releaseDelayMs(directory: string): number {
  if (isChatDirectoryPath(directory)) return CHAT_LOCATION_RELEASE_DELAY_MS;
  const { availableWorktreesByProject } = useSessionUIStore.getState();
  return isWorktreeDirectory(directory, availableWorktreesByProject) ? WORKTREE_LOCATION_RELEASE_DELAY_MS : PROJECT_LOCATION_RELEASE_DELAY_MS;
}

function folderUse(directory: string): DirectoryUse {
  if (isDirectoryExternallyViewed(directory) || indexedBlockingRequestDirectories().has(directory)) return "busy";
  return directoryUse(directory, getSyncChildStores().getChild(directory)?.getState());
}

async function hasPendingRequests(directory: string): Promise<boolean> {
  const options = { directories: [directory] };
  const pending = await Promise.all([opencodeClient.listPendingPermissions(options), opencodeClient.listPendingForms(options)]);
  return pending.some((requests) => requests.length > 0);
}

export function releaseLeftFolders(project: () => string, runtimeEpoch: () => number): void {
  const chosen = select(useDirectoryStore, (state) => isDirectoryUnknown(state) ? "" : state.currentDirectory);
  const inUse = () => new Set([chosen(), project()].flatMap((directory) => normalizePath(directory) || []));
  effect(() => {
    void runtimeEpoch();
    const runtimeKey = getRuntimeKey();
    const sdk = opencodeClient.getSdkClient();
    const release = createRealLocationRelease({
      releaseDelayMs,
      isCurrentDirectory: (directory) => untracked(inUse).has(directory),
      directoryUse: folderUse,
      release: async (directory) => {
        if (getRuntimeKey() !== runtimeKey || opencodeClient.getSdkClient() !== sdk) return;
        if (await hasPendingRequests(directory) || untracked(inUse).has(directory)) return;
        await opencodeClient.releaseLocation(directory);
      },
    });
    let previous = untracked(inUse);
    effect(() => {
      const next = inUse();
      untracked(() => {
        for (const directory of next) release.directoryChanged(null, directory);
        for (const directory of previous) if (!next.has(directory)) release.directoryChanged(directory, null);
      });
      previous = next;
    });
    const stopAssists = subscribeSessionAssistSettled((matches) => release.recheck(matches));
    return () => {
      stopAssists();
      release.dispose();
    };
  });
}
