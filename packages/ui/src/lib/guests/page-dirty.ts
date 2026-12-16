import { normalizePageDirtyReason } from '@openchamber/sdk';
import { create } from 'zustand';

import { hasDesktopInvoke, invokeDesktop } from '@/lib/desktop';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { useGuestsStore } from '@/lib/guests/store';

type DirtyGuestPageEntry = {
  documentToken: symbol;
  guestId: string;
  runtimeKey: string;
  reason?: string;
};

type DesktopGuardSnapshot = {
  dirty: boolean;
  title: string;
};

export type GuestPageLeaveDecision =
  | { allowed: true; run: <T>(fn: () => T) => T }
  | { allowed: false };

type PendingGuestPageLeave = {
  documentToken: symbol;
  guestId: string;
  runtimeKey: string;
  reason?: string;
  resolve: (decision: GuestPageLeaveDecision) => void;
};

type GuestPageDirtyStoreState = {
  dirtyGuestIds: ReadonlySet<string>;
  pendingLeave: PendingGuestPageLeave | null;
};

export const useGuestPageDirtyStore = create<GuestPageDirtyStoreState>()(() => ({
  dirtyGuestIds: new Set<string>(),
  pendingLeave: null,
}));

const entries = new Map<symbol, DirtyGuestPageEntry>();
let approvedDocumentToken: symbol | null = null;
let readOpenGuestPageId: () => string | null = () => null;
let unsubscribeOpenGuestPage: (() => void) | null = null;
let beforeUnloadAttached = false;
let lastDesktopGuard: DesktopGuardSnapshot = { dirty: false, title: '' };

const handleBeforeUnload = (event: BeforeUnloadEvent): void => {
  if (!getActiveDirtyGuestPage()) return;
  event.preventDefault();
  event.returnValue = '';
};

const resolveHostPageTitle = (guestId: string): string => {
  const guest = useGuestsStore.getState().guests.find((entry) => entry.id === guestId);
  return (guest?.pageTitle ?? guest?.name ?? guestId).trim() || guestId;
};

const syncBeforeUnload = (dirty: boolean): void => {
  if (!('window' in globalThis)) return;
  if (dirty && !beforeUnloadAttached) {
    window.addEventListener('beforeunload', handleBeforeUnload);
    beforeUnloadAttached = true;
  } else if (!dirty && beforeUnloadAttached) {
    window.removeEventListener('beforeunload', handleBeforeUnload);
    beforeUnloadAttached = false;
  }
};

const syncDesktopGuard = (active: DirtyGuestPageEntry | null): void => {
  const dirty = active !== null;
  const title = active ? resolveHostPageTitle(active.guestId) : '';
  if (lastDesktopGuard.dirty === dirty && lastDesktopGuard.title === title) return;
  lastDesktopGuard = { dirty, title };
  if (!hasDesktopInvoke()) return;
  void invokeDesktop('desktop_set_unsaved_page_guard', dirty ? { dirty: true, title } : { dirty: false }).catch(() => undefined);
};

const publishDirtyState = (): void => {
  const runtimeKey = getRuntimeKey();
  const nextIds = new Set<string>();
  for (const entry of entries.values()) {
    if (entry.runtimeKey === runtimeKey) nextIds.add(entry.guestId);
  }
  const active = getActiveDirtyGuestPage();
  const pending = useGuestPageDirtyStore.getState().pendingLeave;
  let nextPending = pending;
  if (pending && (!active || active.documentToken !== pending.documentToken || active.runtimeKey !== pending.runtimeKey)) {
    nextPending = null;
    pending.resolve({ allowed: false });
  } else if (pending && active && pending.reason !== active.reason) {
    nextPending = { ...pending, reason: active.reason };
  }
  useGuestPageDirtyStore.setState({ dirtyGuestIds: nextIds, pendingLeave: nextPending });
  syncBeforeUnload(active !== null);
  syncDesktopGuard(active);
};

export const connectOpenGuestPageReader = (
  read: () => string | null,
  subscribe: (listener: () => void) => () => void,
): void => {
  unsubscribeOpenGuestPage?.();
  readOpenGuestPageId = read;
  unsubscribeOpenGuestPage = subscribe(() => {
    publishDirtyState();
  });
  publishDirtyState();
};

export const getActiveDirtyGuestPage = (): DirtyGuestPageEntry | null => {
  const openGuestPageId = readOpenGuestPageId();
  if (!openGuestPageId) return null;
  const runtimeKey = getRuntimeKey();
  for (const entry of entries.values()) {
    if (entry.guestId === openGuestPageId && entry.runtimeKey === runtimeKey) {
      return entry;
    }
  }
  return null;
};

export const hasActiveDirtyGuestPage = (): boolean => getActiveDirtyGuestPage() !== null;

export const useIsGuestPageDirty = (guestId: string | null): boolean => (
  useGuestPageDirtyStore((state) => Boolean(guestId && state.dirtyGuestIds.has(guestId)))
);

export const setGuestPageDirty = (
  documentToken: symbol,
  state: { guestId: string; runtimeKey: string; dirty: boolean; reason?: string },
): void => {
  if (!state.dirty) {
    if (!entries.delete(documentToken)) return;
    publishDirtyState();
    return;
  }
  const reason = normalizePageDirtyReason(state.reason);
  const existing = entries.get(documentToken);
  if (
    existing
    && existing.guestId === state.guestId
    && existing.runtimeKey === state.runtimeKey
    && existing.reason === reason
  ) {
    return;
  }
  const next: DirtyGuestPageEntry = { documentToken, guestId: state.guestId, runtimeKey: state.runtimeKey };
  if (reason) next.reason = reason;
  entries.set(documentToken, next);
  publishDirtyState();
};

export const clearGuestPageDirty = (documentToken: symbol): void => {
  if (!entries.delete(documentToken)) return;
  publishDirtyState();
};

export const clearGuestPageDirtyForGuest = (guestId: string, runtimeKey: string = getRuntimeKey()): void => {
  let removed = false;
  for (const [token, entry] of entries.entries()) {
    if (entry.guestId === guestId && entry.runtimeKey === runtimeKey) {
      entries.delete(token);
      removed = true;
    }
  }
  if (removed) publishDirtyState();
};

export const resetGuestPageDirtyForRuntimeSwitch = (): void => {
  approvedDocumentToken = null;
  entries.clear();
  const pending = useGuestPageDirtyStore.getState().pendingLeave;
  if (pending) {
    useGuestPageDirtyStore.setState({ dirtyGuestIds: new Set<string>(), pendingLeave: null });
    pending.resolve({ allowed: false });
  } else if (useGuestPageDirtyStore.getState().dirtyGuestIds.size > 0) {
    useGuestPageDirtyStore.setState({ dirtyGuestIds: new Set<string>(), pendingLeave: null });
  }
  syncBeforeUnload(false);
  syncDesktopGuard(null);
};

const runApprovedForToken = <T,>(documentToken: symbol, runtimeKey: string, fn: () => T): T => {
  const latest = getActiveDirtyGuestPage();
  if (latest && (latest.documentToken !== documentToken || latest.runtimeKey !== runtimeKey)) {
    return fn();
  }
  const previous = approvedDocumentToken;
  approvedDocumentToken = documentToken;
  try {
    return fn();
  } finally {
    approvedDocumentToken = previous;
  }
};

export const requestGuestPageLeave = (): Promise<GuestPageLeaveDecision> => {
  const active = getActiveDirtyGuestPage();
  if (!active || approvedDocumentToken === active.documentToken) {
    return Promise.resolve({ allowed: true, run: (fn) => fn() });
  }
  if (useGuestPageDirtyStore.getState().pendingLeave !== null) {
    return Promise.resolve({ allowed: false });
  }
  return new Promise<GuestPageLeaveDecision>((resolve) => {
    useGuestPageDirtyStore.setState({
      pendingLeave: {
        documentToken: active.documentToken,
        guestId: active.guestId,
        runtimeKey: active.runtimeKey,
        reason: active.reason,
        resolve,
      },
    });
  });
};

export const confirmGuestPageLeave = (): void => {
  const pending = useGuestPageDirtyStore.getState().pendingLeave;
  if (!pending) return;
  useGuestPageDirtyStore.setState({ pendingLeave: null });
  const current = getActiveDirtyGuestPage();
  if (!current || current.documentToken !== pending.documentToken || current.runtimeKey !== pending.runtimeKey) {
    pending.resolve({ allowed: false });
    return;
  }
  pending.resolve({
    allowed: true,
    run: <T,>(fn: () => T) => runApprovedForToken(pending.documentToken, pending.runtimeKey, fn),
  });
};

export const cancelGuestPageLeave = (): void => {
  const pending = useGuestPageDirtyStore.getState().pendingLeave;
  if (!pending) return;
  useGuestPageDirtyStore.setState({ pendingLeave: null });
  pending.resolve({ allowed: false });
};

export const runAfterGuestPageLeave = async (proceed: () => boolean, revalidate?: () => Promise<void>): Promise<boolean> => {
  const runtimeKey = getRuntimeKey();
  const documentToken = getActiveDirtyGuestPage()?.documentToken;
  const decision = await requestGuestPageLeave();
  if (!decision.allowed) return false;
  if (revalidate) await revalidate();
  if (getRuntimeKey() !== runtimeKey || getActiveDirtyGuestPage()?.documentToken !== documentToken) return false;
  return decision.run(proceed);
};

export const guardGuestPageLeave = (proceed: () => void): boolean => {
  const active = getActiveDirtyGuestPage();
  if (!active || approvedDocumentToken === active.documentToken) {
    proceed();
    return true;
  }
  if (useGuestPageDirtyStore.getState().pendingLeave !== null) {
    return false;
  }
  void requestGuestPageLeave().then((decision) => {
    if (decision.allowed) decision.run(proceed);
  });
  return false;
};
