import { isWorkflowQuestionPageId } from './workflows/engine/questions.js';

export type DesktopUpdateIdle = { state: 'idle' | 'busy' | 'unknown' };
type State = DesktopUpdateIdle['state'];

export type SessionStateReader = {
  getSessionStateSnapshot: () => Readonly<Record<string, { status: string }>>;
  getSessionActivitySnapshot: () => Readonly<Record<string, { type: string }>>;
  getPendingBlockingRequestsSnapshot: () => Readonly<Record<string, {
    permissions: readonly unknown[]; forms: readonly unknown[]; pages: readonly { id: string }[];
  }>>;
};

export function readSessionActivity(runtime: SessionStateReader): State {
  const working = workingSessionIds(runtime);
  return working === null ? 'unknown' : working.size > 0 ? 'busy' : 'idle';
}

export function workingSessionIds(runtime: SessionStateReader): Set<string> | null {
  const sessions = runtime.getSessionStateSnapshot();
  const active = new Set<string>();
  for (const [id, phase] of Object.entries(runtime.getSessionActivitySnapshot())) {
    if (phase.type === 'busy') active.add(id);
  }
  for (const [id, pending] of Object.entries(runtime.getPendingBlockingRequestsSnapshot())) {
    const pages = pending.pages.filter((page) => !isWorkflowQuestionPageId(page.id));
    if (pending.permissions.length || pending.forms.length || pages.length) active.add(id);
  }
  for (const [id, { status }] of Object.entries(sessions)) {
    if (status === 'busy' || status === 'retry') active.add(id);
    else if (status !== 'idle' && !active.has(id)) return null;
  }
  return active;
}
