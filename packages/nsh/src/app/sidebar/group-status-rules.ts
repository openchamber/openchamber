import { getSessionFolderScopes } from "@/components/session/sidebar/sessions/sessionFolderIdentity";
import type { SessionSidebarGroupStatus } from "@/components/session/sidebar/sessionSidebarRowModel";
import type { SessionGroup } from "@/components/session/sidebar/types";
import { normalizePath } from "@/lib/pathNormalization";

export type Section = { project: { id: string }; groups: readonly SessionGroup[] };

const statusOf = (state: SessionSidebarGroupStatus["state"], directory: string | null): SessionSidebarGroupStatus => (
  { state, directory, canGrantAccess: false }
);

export function groupStatuses(input: {
  sections: readonly Section[];
  chatGroup: SessionGroup | null;
  loaded: ReadonlySet<string>;
  failed: ReadonlySet<string>;
  startFailed: ReadonlySet<string>;
  paused: (directory: string) => boolean;
  listLoaded: boolean;
  listFailed: boolean;
}): Map<string, SessionSidebarGroupStatus> {
  const statuses = new Map<string, SessionSidebarGroupStatus>();
  const add = (key: string, group: SessionGroup) => {
    const directories = getSessionFolderScopes(group).flatMap((scope) => normalizePath(scope.directory) ?? []);
    const [first, ...others] = [
      ...directories.filter(input.paused).map((directory) => statusOf("trust-paused", directory)),
      ...directories.filter((directory) => !input.paused(directory) && input.startFailed.has(directory))
        .map((directory) => statusOf("initialization-failed", directory)),
    ];
    if (first) return statuses.set(key, others.length > 0 ? { ...first, others } : first);
    const complete = input.listLoaded || (group.isArchivedBucket !== true && directories.length > 0
      && directories.every((directory) => input.loaded.has(directory)));
    if (complete) return statuses.set(key, statusOf("ready", directories[0] ?? null));
    const failed = input.listFailed || directories.some((directory) => input.failed.has(directory));
    return statuses.set(key, statusOf(failed ? "load-failed" : "loading", null));
  };
  for (const section of input.sections) for (const group of section.groups) add(`${section.project.id}:${group.id}`, group);
  if (input.chatGroup) add("activity:chats", input.chatGroup);
  return statuses;
}
