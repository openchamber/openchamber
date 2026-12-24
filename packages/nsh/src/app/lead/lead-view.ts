import { signal, type Accessor } from "nsh";

import { getLeadDigest, isLeadSession } from "@/lib/sessionLead";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { memo, select, track } from "../../state/bind";
import { getRuntimeKey } from "../../state/runtime-switch";
import type { LeadTarget } from "./lead-digest";

export const leadKey = (sessionId: Accessor<string | null>): Accessor<string | null> => memo(() => {
  const id = sessionId();
  return id && isLeadSession(track(useGlobalSessionsStore).entityById.get(id)) ? `${getRuntimeKey()}\n${id}` : null;
});

export function leadTarget(sessionId: Accessor<string | null>, directory: Accessor<string | null | undefined>): Accessor<LeadTarget | null> {
  const key = leadKey(sessionId);
  return memo(() => {
    const id = sessionId();
    const folder = directory();
    const owner = key();
    return id && folder && owner ? { sessionId: id, directory: folder, owner } : null;
  }, (previous, next) => leadTargetKey(previous) === leadTargetKey(next));
}

export const leadTargetKey = (target: LeadTarget | null) => (target ? `${target.owner}\n${target.directory}` : "");

export const agentsShownFor = signal<string | null>(null);

export function currentLead(): Accessor<{ waiting: number } | null> {
  const sessionId = select(useSessionUIStore, (state) => state.currentSessionId);
  const key = leadKey(sessionId);
  const metadata = memo(() => track(useGlobalSessionsStore).entityById.get(sessionId() ?? "")?.metadata);
  const waiting = memo(() => {
    const current = metadata();
    return (current && getLeadDigest({ metadata: current })?.questions.length) || 0;
  });
  return memo(() => (key() ? { waiting: waiting() } : null), (previous, next) => previous?.waiting === next?.waiting && !previous === !next);
}
