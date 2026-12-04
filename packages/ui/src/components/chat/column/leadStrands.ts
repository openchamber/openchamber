import React from 'react';

import type { Session } from '@/lib/opencode/model';
import { readSessionReport, type SessionReport } from '@/lib/sessionLead';
import { useGlobalBlockingRequestsStore } from '@/sync/global-blocking-requests';
import { useBackgroundWorkSessionIds, useGlobalSessionStatusStore } from '@/sync/global-session-status';
import { useSessionsByIds } from '@/sync/live-session-hooks';

export type StrandState =
  | { kind: 'asksYou'; permission: boolean; form: boolean }
  | { kind: 'working' }
  | { kind: 'waiting'; waitingFor: string | undefined; at: number; minutes: number | undefined }
  | { kind: 'needsLead' }
  | { kind: 'failed' }
  | { kind: 'done' };

export type LeadChild = { session: Session; state: StrandState | null };

const ASKS_NOTHING = '';

export const strandState = (report: SessionReport | null, working: boolean, asks: { permission: boolean; form: boolean } | null): StrandState | null => {
  if (asks) return { kind: 'asksYou', ...asks };
  if (working) return { kind: 'working' };
  if (!report) return null;
  if (report.state === 'waiting') return { kind: 'waiting', waitingFor: report.waitingFor, at: report.at, minutes: report.minutes };
  if (report.state === 'needs-decision') return { kind: 'needsLead' };
  return { kind: report.state };
};

const STRAND_STATE_ORDER = ['asksYou', 'working', 'waiting', 'needsLead', 'failed', 'done'] as const satisfies readonly StrandState['kind'][];

export const countStrandStates = (states: readonly (StrandState | null | undefined)[]): Array<{ kind: StrandState['kind']; count: number }> => (
  STRAND_STATE_ORDER.flatMap((kind) => {
    const count = states.filter((state) => state?.kind === kind).length;
    return count > 0 ? [{ kind, count }] : [];
  })
);

export function useLeadChildren(sessionIds: readonly string[]): ReadonlyMap<string, LeadChild> {
  const key = [...new Set(sessionIds)].join('\n');
  const ids = React.useMemo(() => (key ? key.split('\n') : []), [key]);
  const sessions = useSessionsByIds(ids);
  const running = useGlobalSessionStatusStore((state) => ids.filter((id) => state.activeSessionIds.has(id)).join('\n'));
  const background = useBackgroundWorkSessionIds(ids);
  const asking = useGlobalBlockingRequestsStore((state) => ids.map((id) => {
    const pending = state.bySession.get(id);
    if (!pending) return ASKS_NOTHING;
    return `${pending.permissions.length > 0 ? 'p' : ''}${pending.forms.length + pending.pages.length > 0 ? 'f' : ''}`;
  }).join('\n'));
  return React.useMemo(() => {
    const runningIds = new Set(running ? running.split('\n') : []);
    const asks = asking.split('\n');
    const children = new Map<string, LeadChild>();
    ids.forEach((id, index) => {
      const session = sessions[index];
      if (!session) return;
      const ask = asks[index] ?? ASKS_NOTHING;
      children.set(id, {
        session,
        state: strandState(
          readSessionReport(session),
          runningIds.has(id) || background.has(id),
          ask ? { permission: ask.includes('p'), form: ask.includes('f') } : null,
        ),
      });
    });
    return children;
  }, [asking, background, ids, running, sessions]);
}
