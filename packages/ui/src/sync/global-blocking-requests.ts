import { create } from 'zustand';
import type { SyncEvent } from '@/lib/opencode/events';
import { normalizeProjectPath } from '@/lib/projectResolution';
import type { FormField, FormRequest, PermissionRequest } from '@/lib/opencode/model';
import { formAnswerableSchema, type HostSessionStatusSnapshot } from '@/lib/opencode/session-status';
import { isSameUpstream, nodeIdOfLocation } from '@/lib/locations/location';
import { traitsOf } from '@/lib/locations/traits';
import { afterDelay } from '@/lib/timing/afterDelay';
import { collectSessionAndAncestorIds } from './global-session-status';
import { promoteSessionAttentionOrdering } from './session-ordering';
import { sessionReadDirectory } from './session-read-directory';
import { recordSettledBlockingRequest } from './directory-recovery-snapshots';

export type BlockingPermissionRequest = Pick<PermissionRequest, 'id' | 'sessionID' | 'action' | 'resources' | 'save' | 'message'>;
export type BlockingFormRequest = Pick<FormRequest, 'id' | 'sessionID' | 'title' | 'metadata'> & { fields?: FormField[] };
type BlockingPageRequest = { id: string; sessionID: string; title: string };

export type PendingBlockingRequests = {
  directory: string;
  permissions: readonly BlockingPermissionRequest[];
  forms: readonly BlockingFormRequest[];
  pages: readonly BlockingPageRequest[];
};

export type HostBlockingSnapshotScope = { all: boolean; machines: Set<string> };

type GlobalBlockingRequestsState = {
  bySession: ReadonlyMap<string, PendingBlockingRequests>;
};

export type BlockingRequestKinds = { hasPermission: boolean; hasForm: boolean };

const EMPTY: readonly never[] = [];
type WaitingPageEvent = Extract<SyncEvent, { type: 'openchamber.page-waiting' | 'openchamber.page-settled' | 'session.deleted' }>;
const settledRequests = new Map<string, number>();
let settledCount = 0;
const settledKey = (kind: 'permissions' | 'forms', sessionId: string, requestId: string): string => `${kind}:${sessionId}:${requestId}`;
const markSettled = (key: string): void => {
  settledRequests.set(key, ++settledCount);
};
const pageSnapshotObservers = new Set<(event: WaitingPageEvent) => void>();
let hostPendingSnapshotObserved = false;

export const hasHostBlockingSnapshot = (): boolean => hostPendingSnapshotObserved;

const recordWaitingPageEvent = (event: WaitingPageEvent): void => {
  for (const observer of pageSnapshotObservers) observer(event);
};

export const useGlobalBlockingRequestsStore = create<GlobalBlockingRequestsState>(() => ({
  bySession: new Map(),
}));

export const holdsTurn = (page: { id: string }): boolean => !page.id.startsWith('workflow:');

export const useIsPageWaiting = (sessionId: string | null | undefined): boolean => (
  useGlobalBlockingRequestsStore((state) => Boolean(sessionId && state.bySession.get(sessionId)?.pages.some(holdsTurn)))
);

export const useIsCallWaiting = (sessionId: string | null | undefined, callId: string | null | undefined): boolean => (
  useGlobalBlockingRequestsStore((state) => Boolean(sessionId && callId && state.bySession.get(sessionId)?.pages.some((page) => page.id === callId)))
);

export const settledPageKeys = (
  previous: ReadonlyMap<string, PendingBlockingRequests>,
  next: ReadonlyMap<string, PendingBlockingRequests>,
): string[] => {
  const settled: string[] = [];
  for (const [sessionId, entry] of previous) {
    if (entry.pages.length === 0) continue;
    const remaining = next.get(sessionId)?.pages;
    if (remaining === entry.pages) continue;
    const kept = new Set(remaining?.map((page) => page.id));
    for (const page of entry.pages) if (!kept.has(page.id)) settled.push(`${sessionId}:${page.id}`);
  }
  return settled;
};

export const resetGlobalBlockingRequests = (): void => {
  pageSnapshotObservers.clear();
  settledRequests.clear();
  hostPendingSnapshotObserved = false;
  useGlobalBlockingRequestsStore.setState({ bySession: new Map() });
};

const normalizeDirectory = (directory: string): string => normalizeProjectPath(directory) ?? directory;

const toBlockingPermission = ({ id, sessionID, action, resources, save, message }: PermissionRequest): BlockingPermissionRequest => (
  { id, sessionID, action, resources, save, message }
);
const toBlockingForm = ({ id, sessionID, title, fields, metadata }: FormRequest): BlockingFormRequest => (
  { id, sessionID, title, ...formAnswerableSchema.parse({ fields, metadata }) }
);

const upsertRequest = <T extends { id: string }>(list: readonly T[], request: T): readonly T[] | null => {
  const index = list.findIndex((entry) => entry.id === request.id);
  if (index === -1) return [...list, request];
  if (JSON.stringify(list[index]) === JSON.stringify(request)) return null;
  const next = [...list];
  next[index] = request;
  return next;
};

const withoutRequest = <T extends { id: string }>(list: readonly T[], requestId: string | undefined): readonly T[] | null => {
  if (!requestId) return list.length === 0 ? null : EMPTY;
  const next = list.filter((entry) => entry.id !== requestId);
  return next.length === list.length ? null : next;
};

type Draft = Map<string, PendingBlockingRequests>;

type BlockingRequest =
  | { kind: 'permission'; request: BlockingPermissionRequest }
  | { kind: 'form'; request: BlockingFormRequest }
  | { kind: 'page'; request: BlockingPageRequest };

class Reducer {
  private draft: Draft | null = null;

  constructor(private readonly state: GlobalBlockingRequestsState) {}

  current(sessionId: string): PendingBlockingRequests | undefined {
    return (this.draft ?? this.state.bySession).get(sessionId);
  }

  write(sessionId: string, entry: PendingBlockingRequests): void {
    this.draft ??= new Map(this.state.bySession);
    if (entry.permissions.length === 0 && entry.forms.length === 0 && entry.pages.length === 0) this.draft.delete(sessionId);
    else this.draft.set(sessionId, entry);
  }

  ask(directory: string, sessionId: string, request: BlockingRequest): boolean {
    const existing = this.current(sessionId) ?? { directory, permissions: EMPTY, forms: EMPTY, pages: EMPTY };
    const existingList = request.kind === 'permission'
      ? existing.permissions
      : request.kind === 'form'
        ? existing.forms
        : existing.pages;
    const isNew = !existingList.some((entry) => entry.id === request.request.id);
    const permissions = request.kind === 'permission' ? upsertRequest(existing.permissions, request.request) : null;
    const forms = request.kind === 'form' ? upsertRequest(existing.forms, request.request) : null;
    const pages = request.kind === 'page' ? upsertRequest(existing.pages, request.request) : null;
    if (!permissions && !forms && !pages && existing.directory === directory) return false;
    this.write(sessionId, {
      directory,
      permissions: permissions ?? existing.permissions,
      forms: forms ?? existing.forms,
      pages: pages ?? existing.pages,
    });
    return isNew;
  }

  settle(kind: 'permissions' | 'forms' | 'pages', sessionId: string, requestId: string | undefined): void {
    const existing = this.current(sessionId);
    if (!existing) return;
    const remaining = withoutRequest<{ id: string }>(existing[kind], requestId);
    if (remaining) this.write(sessionId, { ...existing, [kind]: remaining });
  }

  remove(sessionId: string): void {
    const existing = this.current(sessionId);
    if (!existing) return;
    this.write(sessionId, { ...existing, permissions: EMPTY, forms: EMPTY, pages: EMPTY });
  }

  publish(): void {
    if (this.draft) useGlobalBlockingRequestsStore.setState({ bySession: this.draft });
  }
}

export const settleBlockingRequest = (kind: 'permissions' | 'forms', sessionId: string, requestId: string): void => {
  markSettled(settledKey(kind, sessionId, requestId));
  recordSettledBlockingRequest(kind, sessionId, requestId);
  const reducer = new Reducer(useGlobalBlockingRequestsStore.getState());
  reducer.settle(kind, sessionId, requestId);
  reducer.publish();
};

export const applyGlobalBlockingRequestEvents = (rawDirectory: string, payloads: readonly SyncEvent[]): void => {
  if (payloads.length === 0) return;
  const directory = normalizeDirectory(rawDirectory);
  const reducer = new Reducer(useGlobalBlockingRequestsStore.getState());
  const promotedIds = new Set<string>();

  const promote = (sessionId: string): void => {
    for (const id of collectSessionAndAncestorIds(sessionId)) {
      promotedIds.delete(id);
      promotedIds.add(id);
    }
  };

  for (const payload of payloads) {
    switch (payload.type) {
      case 'permission.asked': {
        const request = payload.properties;
        if (!request.sessionID || !request.id) continue;
        settledRequests.delete(settledKey('permissions', request.sessionID, request.id));
        if (reducer.ask(directory, request.sessionID, { kind: 'permission', request: toBlockingPermission(request) })) promote(request.sessionID);
        continue;
      }
      case 'form.created': {
        const { form } = payload.properties;
        if (!form.sessionID || !form.id) continue;
        settledRequests.delete(settledKey('forms', form.sessionID, form.id));
        if (reducer.ask(directory, form.sessionID, { kind: 'form', request: toBlockingForm(form) })) promote(form.sessionID);
        continue;
      }
      case 'permission.replied': {
        const { sessionID, requestID } = payload.properties;
        if (sessionID && requestID) markSettled(settledKey('permissions', sessionID, requestID));
        if (sessionID) reducer.settle('permissions', sessionID, requestID);
        continue;
      }
      case 'form.settled': {
        const { sessionID, formID } = payload.properties;
        if (sessionID && formID) markSettled(settledKey('forms', sessionID, formID));
        if (sessionID) reducer.settle('forms', sessionID, formID);
        continue;
      }
      case 'session.deleted': {
        recordWaitingPageEvent(payload);
        const { sessionID } = payload.properties;
        if (sessionID) reducer.remove(sessionID);
        continue;
      }
      default:
        continue;
    }
  }

  reducer.publish();
  if (promotedIds.size > 0) promoteSessionAttentionOrdering(promotedIds);
};

export const watchListedForms = (directory: string): ((listed: readonly FormRequest[], addUnmarked?: boolean) => void) => {
  const settledBeforeRead = settledCount;
  const before = useGlobalBlockingRequestsStore.getState().bySession;
  const changedInGap = (form: FormRequest): boolean => {
    const held = useGlobalBlockingRequestsStore.getState().bySession.get(form.sessionID)?.forms.find(({ id }) => id === form.id);
    return held !== undefined && before.get(form.sessionID)?.forms.includes(held) === true
      && JSON.stringify(held) !== JSON.stringify(toBlockingForm(form));
  };
  return (listed, addUnmarked) => applyGlobalBlockingRequestEvents(directory, listed
    .filter((form) => {
      const settledAt = settledRequests.get(settledKey('forms', form.sessionID, form.id));
      return settledAt === undefined ? addUnmarked || changedInGap(form) : settledAt <= settledBeforeRead;
    })
    .map((form) => ({ type: 'form.created', properties: { form } })));
};

export const indexedBlockingRequestDirectories = (): Set<string> => new Set(
  [...useGlobalBlockingRequestsStore.getState().bySession]
    .filter(([, entry]) => entry.permissions.length > 0 || entry.forms.length > 0)
    .map(([sessionId, entry]) => sessionReadDirectory(sessionId, entry.directory) ?? entry.directory),
);

export const indexedBlockingRequestSessionIds = (rawDirectory: string): string[] => {
  const directory = normalizeDirectory(rawDirectory);
  return [...useGlobalBlockingRequestsStore.getState().bySession]
    .filter(([sessionId, entry]) => (entry.permissions.length > 0 || entry.forms.length > 0) && sessionReadDirectory(sessionId, entry.directory) === directory)
    .map(([sessionId]) => sessionId);
};

export const settleAbsentBlockingRequests = (
  rawDirectory: string,
  kind: 'permissions' | 'forms',
  sessionIds: readonly string[],
  indexedBeforeRead: GlobalBlockingRequestsState['bySession'],
  live: Readonly<Record<string, readonly { id: string }[]>>,
): void => {
  const directory = normalizeDirectory(rawDirectory);
  const reducer = new Reducer(useGlobalBlockingRequestsStore.getState());
  for (const sessionId of sessionIds) {
    const indexed = indexedBeforeRead.get(sessionId);
    if (indexed?.directory !== directory) continue;
    for (const request of indexed[kind]) {
      if (live[sessionId]?.some((entry) => entry.id === request.id)) continue;
      markSettled(settledKey(kind, sessionId, request.id));
      reducer.settle(kind, sessionId, request.id);
    }
  }
  reducer.publish();
};

export const applyWaitingPageEvent = (
  event: Extract<SyncEvent, { type: 'openchamber.page-waiting' | 'openchamber.page-settled' }>,
  resolveDirectory: (sessionId: string) => string | null,
): void => {
  recordWaitingPageEvent(event);
  const reducer = new Reducer(useGlobalBlockingRequestsStore.getState());
  let promotedIds: string[] = [];
  if (event.type === 'openchamber.page-settled') {
    reducer.settle('pages', event.properties.sessionID, event.properties.pageID);
  } else {
    const { sessionID, page } = event.properties;
    const directory = event.properties.directory ?? resolveDirectory(sessionID);
    if (!directory) return;
    if (reducer.ask(normalizeDirectory(directory), sessionID, { kind: 'page', request: { id: page.id, sessionID, title: page.title } })) {
      promotedIds = collectSessionAndAncestorIds(sessionID);
    }
  }
  reducer.publish();
  if (promotedIds.length > 0) promoteSessionAttentionOrdering(promotedIds);
};

export const replaceWaitingPages = (
  sessionId: string,
  directory: string,
  pages: readonly { id: string; title: string }[],
  resolveDirectory: (sessionId: string) => string | null,
): void => {
  const reducer = new Reducer(useGlobalBlockingRequestsStore.getState());
  const existing = reducer.current(sessionId);
  const owner = existing?.directory ?? resolveDirectory(sessionId);
  if (owner && !isSameUpstream(owner, directory)) return;
  for (const { id } of existing?.pages ?? EMPTY) {
    if (pages.some((page) => page.id === id)) continue;
    recordWaitingPageEvent({ type: 'openchamber.page-settled', properties: { sessionID: sessionId, pageID: id } });
    reducer.settle('pages', sessionId, id);
  }
  for (const { id, title } of pages) {
    recordWaitingPageEvent({ type: 'openchamber.page-waiting', properties: { sessionID: sessionId, directory, page: { id, title } } });
    reducer.ask(normalizeDirectory(directory), sessionId, { kind: 'page', request: { id, sessionID: sessionId, title } });
  }
  reducer.publish();
};

type WaitingPage = { id: string; title: string };

const WAITING_PAGES_RETRY_MS = [1_000, 2_000, 4_000, 8_000, 16_000, 30_000];

const pause = (ms: number, signal: AbortSignal): Promise<void> => new Promise((resolve) => {
  const done = () => {
    cancel();
    signal.removeEventListener('abort', done);
    resolve();
  };
  const cancel = afterDelay(ms, done);
  signal.addEventListener('abort', done, { once: true });
});

export const readWaitingPages = async (
  sessionId: string,
  directory: string,
  read: () => Promise<readonly WaitingPage[] | null>,
  resolveDirectory: (sessionId: string) => string | null,
  signal: AbortSignal,
): Promise<void> => {
  for (const retryMs of [...WAITING_PAGES_RETRY_MS, null]) {
    const changes = new Map<string, WaitingPage | null>();
    let deleted = false;
    const observe = (event: WaitingPageEvent): void => {
      if (event.properties.sessionID !== sessionId) return;
      if (event.type === 'session.deleted') deleted = true;
      else if (event.type === 'openchamber.page-settled') changes.set(event.properties.pageID, null);
      else changes.set(event.properties.page.id, event.properties.page);
    };
    pageSnapshotObservers.add(observe);
    const listed = await read().catch(() => null);
    const observed = pageSnapshotObservers.delete(observe);
    if (signal.aborted || !observed || deleted) return;
    if (listed) {
      const pages = new Map(listed.map((page) => [page.id, page]));
      for (const [id, page] of changes) {
        if (page) pages.set(id, page);
        else pages.delete(id);
      }
      replaceWaitingPages(sessionId, directory, [...pages.values()], resolveDirectory);
      return;
    }
    if (retryMs === null) return;
    await pause(retryMs, signal);
    if (signal.aborted) return;
  }
};

const withHostRequests = <T extends { id: string }>(
  kind: 'permissions' | 'forms',
  sessionId: string,
  current: readonly T[] | undefined,
  host: readonly T[] | undefined,
  beforeRead?: readonly T[],
): readonly T[] => {
  const indexed = current ?? EMPTY;
  const kept = beforeRead?.length
    ? indexed.filter((request) => !beforeRead.includes(request) || host?.some(({ id }) => id === request.id))
    : indexed;
  const missing = (host ?? EMPTY).filter(({ id }) => (
    !settledRequests.has(settledKey(kind, sessionId, id)) && !kept.some((request) => request.id === id)
  ));
  if (missing.length > 0) return [...kept, ...missing];
  return kept.length === indexed.length ? indexed : kept;
};

export const readHostBlockingRequestsSnapshot = async (
  read: () => Promise<HostSessionStatusSnapshot | null>,
  resolveDirectory: (sessionId: string) => string | null,
  scope?: HostBlockingSnapshotScope,
): Promise<HostSessionStatusSnapshot | null> => {
  const before = useGlobalBlockingRequestsStore.getState().bySession;
  const changes = new Map<string, Map<string, BlockingPageRequest | null> | null>();
  const observe = (event: WaitingPageEvent): void => {
    const sessionId = event.properties.sessionID;
    if (event.type === 'session.deleted') {
      changes.set(sessionId, null);
      return;
    }
    const pages = changes.get(sessionId) ?? new Map<string, BlockingPageRequest | null>();
    if (event.type === 'openchamber.page-settled') pages.set(event.properties.pageID, null);
    else pages.set(event.properties.page.id, { id: event.properties.page.id, sessionID: sessionId, title: event.properties.page.title });
    changes.set(sessionId, pages);
  };
  pageSnapshotObservers.add(observe);
  try {
    const snapshot = await read();
    if (!snapshot || !pageSnapshotObservers.has(observe)) return null;
    if (!snapshot.pending) return snapshot;
    const pending = snapshot.pending;
    const complete = snapshot.complete !== false;
    const state = useGlobalBlockingRequestsStore.getState();
    const reducer = new Reducer(state);
    const sessionIds = new Set([...state.bySession.keys(), ...Object.keys(pending), ...changes.keys()]);
    for (const sessionId of sessionIds) {
      if (changes.get(sessionId) === null) continue;
      const current = state.bySession.get(sessionId);
      const directory = current?.directory ?? resolveDirectory(sessionId);
      if (!directory) continue;
      const nodeId = scope?.machines.size ? nodeIdOfLocation(directory) : null;
      const machine = nodeId !== null && scope?.machines.has(nodeId);
      if (scope?.all === false && !machine) continue;
      const ownServer = traitsOf(directory).ownServer;
      const entry = pending[sessionId];
      const known = ownServer ? current?.pages ?? EMPTY : complete ? entry?.pages ?? EMPTY : [...current?.pages ?? EMPTY, ...entry?.pages ?? EMPTY];
      const pagesById = new Map(known.map(page => [page.id, page]));
      for (const [id, page] of changes.get(sessionId) ?? []) {
        if (page) pagesById.set(id, page);
        else pagesById.delete(id);
      }
      const nextPages = [...pagesById.values()];
      const pages = current && JSON.stringify(current.pages) === JSON.stringify(nextPages) ? current.pages : nextPages;
      const previous = complete && machine ? before.get(sessionId) : undefined;
      const permissions = withHostRequests('permissions', sessionId, current?.permissions, entry?.permissions, previous?.permissions);
      const forms = withHostRequests('forms', sessionId, current?.forms, entry?.forms, previous?.forms);
      if (current && pages === current.pages && permissions === current.permissions && forms === current.forms) continue;
      if (!current && permissions.length === 0 && forms.length === 0 && pages.length === 0) continue;
      reducer.write(sessionId, { directory: normalizeDirectory(directory), permissions, forms, pages });
    }
    reducer.publish();
    if (complete && scope?.all !== false) hostPendingSnapshotObserved = true;
    return snapshot;
  } finally {
    pageSnapshotObservers.delete(observe);
  }
};
