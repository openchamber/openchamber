import { cleanup, effect, signal, untracked } from "nsh";
import type { Accessor } from "nsh";

import { opencodeClient } from "@/lib/opencode/client";
import type { FormRequest, PermissionRequest } from "@/lib/opencode/model";
import { useGlobalBlockingRequestsStore } from "@/sync/global-blocking-requests";

import { memo, select } from "../../state/bind";
import { streamReconnects } from "../../state/connection-bridge";
import { captureRuntimeInstance } from "../../state/runtime-switch";

const RETRY_MS = 3000;

type Kind = "permissions" | "forms";
type Request = { id: string; sessionID: string };

function pendingRequests<T extends Request>(
  kind: Kind,
  children: () => readonly string[],
  directory: () => string | null,
  read: (directory: string) => Promise<readonly T[]>,
) {
  const index = select(useGlobalBlockingRequestsStore, (state) => state.bySession);
  const idsOf = (child: string) => index().get(child)?.[kind].map(({ id }) => id) ?? [];
  const wanted = memo(() => children().flatMap(idsOf).join("\n"));
  const held = signal<readonly T[]>([]);
  let ticket = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;

  const refresh = () => {
    clearTimeout(retry);
    const mine = ++ticket;
    const place = untracked(directory);
    if (!place || !untracked(wanted)) return;
    const current = captureRuntimeInstance();
    const valid = () => mine === ticket && current();
    read(place).then((listed) => {
      if (!valid()) return;
      held.update((previous) => listed.map((request) => {
        const old = previous.find(({ id }) => id === request.id);
        return old && JSON.stringify(old) === JSON.stringify(request) ? old : request;
      }));
    }).catch((error) => {
      if (!valid()) return;
      console.warn(`[SubagentsPanel] Failed to read ${kind}`, error);
      retry = setTimeout(refresh, RETRY_MS);
    });
  };
  effect(() => {
    streamReconnects();
    directory();
    wanted();
    untracked(refresh);
  });
  cleanup(() => {
    ticket += 1;
    clearTimeout(retry);
  });

  const of = (child: string): readonly T[] => {
    const ids = new Set(idsOf(child));
    return ids.size === 0 ? [] : held().filter((request) => request.sessionID === child && ids.has(request.id));
  };
  return { of, refresh };
}

export function createSubagentRequests(children: Accessor<readonly string[]>, directory: () => string | null) {
  return {
    permissions: pendingRequests<PermissionRequest>("permissions", children, directory, (place) => opencodeClient.listPendingPermissions({ directories: [place] })),
    forms: pendingRequests<FormRequest>("forms", children, directory, (place) => opencodeClient.listPendingForms({ directories: [place] })),
  };
}
