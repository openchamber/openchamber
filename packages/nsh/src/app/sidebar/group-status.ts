import type { Accessor } from "nsh";

import type { SessionSidebarGroupStatus } from "@/components/session/sidebar/sessionSidebarRowModel";
import type { SessionGroup } from "@/components/session/sidebar/types";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";

import { memo, select } from "../../state/bind";
import { sameData } from "../../state/same-data";
import { trustPauses } from "./folder-starts";
import { groupStatuses, type Section } from "./group-status-rules";

const sameStatuses = (left: ReadonlyMap<string, SessionSidebarGroupStatus>, right: ReadonlyMap<string, SessionSidebarGroupStatus>): boolean => (
  left.size === right.size && [...left].every(([key, status]) => {
    const other = right.get(key);
    return other?.state === status.state && other.directory === status.directory && sameData(other.others, status.others);
  })
);

export function sidebarGroupStatus(input: {
  sections: Accessor<readonly Section[]>;
  chatGroup: Accessor<SessionGroup | null>;
  loaded: Accessor<ReadonlySet<string>>;
  failed: Accessor<ReadonlySet<string>>;
  startFailed: Accessor<ReadonlySet<string>>;
}): Accessor<Map<string, SessionSidebarGroupStatus>> {
  const listLoaded = select(useGlobalSessionsStore, (state) => state.hasLoaded);
  const listFailed = select(useGlobalSessionsStore, (state) => state.status === "error");
  const paused = trustPauses();
  return memo(() => groupStatuses({
    sections: input.sections(),
    chatGroup: input.chatGroup(),
    loaded: input.loaded(),
    failed: input.failed(),
    startFailed: input.startFailed(),
    paused: paused(),
    listLoaded: listLoaded(),
    listFailed: listFailed(),
  }), sameStatuses);
}
