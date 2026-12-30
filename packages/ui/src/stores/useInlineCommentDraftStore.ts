import type { SourceControlProvider } from '@/lib/source-control/types';
import { create } from 'zustand';
import { z } from 'zod';
import { sourceControlProviderIdSchema } from '@/lib/source-control/providers/descriptor';
import { devtools, persist, type PersistStorage } from 'zustand/middleware';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { normalizePath } from '@/lib/pathNormalization';
import { createDeferredSafeJSONStorage, flushDeferredStorage, getSafeStorage } from './utils/safeStorage';
import { chatQuoteAnchorSchema, type ChatQuoteAnchor } from '@/lib/chatQuoteAnchor';
import { diffCommentOriginSchema, type DiffCommentOrigin } from '@/lib/diffCommentOrigin';

export type InlineCommentSource = 'diff' | 'plan' | 'file' | 'preview-annotation' | 'terminal' | 'pr-comment' | 'pr-check' | 'chat-quote' | 'file-quote';

export type InlineCommentDraftTarget = {
  directory: string;
  sessionKey: string;
};

type InlineCommentDraftOwner = InlineCommentDraftTarget & { runtimeKey: string };

type NewInlineCommentDraft = Omit<InlineCommentDraft, 'id' | 'createdAt' | 'sessionKey'> & { id?: string };

export interface InlineCommentDraft {
  id: string;
  sessionKey: string;
  source: InlineCommentSource;
  fileLabel: string;
  diffFileKey?: string;
  startLine: number;
  endLine: number;
  side?: 'original' | 'modified';
  code: string;
  contextBefore?: string;
  contextAfter?: string;
  changedCode?: string;
  language: string;
  text: string;
  terminalId?: string;
  anchor?: ChatQuoteAnchor;
  provider?: SourceControlProvider;
  origin?: DiffCommentOrigin;
  composing?: boolean;
  screenshot?: string;
  createdAt: number;
}

export const EMPTY_INLINE_COMMENT_DRAFTS: InlineCommentDraft[] = [];

export const createInlineCommentDraftId = (): string => `icd-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;

interface InlineCommentDraftState {
  drafts: Record<string, InlineCommentDraft[]>;
}

interface InlineCommentDraftActions {
  addDraft: (target: InlineCommentDraftTarget | InlineCommentDraftOwner, draft: NewInlineCommentDraft, options?: { written?: boolean }) => string | null;
  restoreWrittenDraft: (owner: InlineCommentDraftOwner, draft: NewInlineCommentDraft) => string | null;
  updateDraft: (target: InlineCommentDraftTarget | InlineCommentDraftOwner, draftId: string, updates: Partial<Omit<InlineCommentDraft, 'id' | 'createdAt' | 'sessionKey'>>) => boolean;
  relabelDrafts: (runtimeKey: string, relabel: (draft: InlineCommentDraft) => string | null) => void;
  migrateCommitDraftLabels: (target: InlineCommentDraftOwner, hash: string, legacyPaths: ReadonlyMap<string, string>) => void;
  removeDraft: (target: InlineCommentDraftTarget, draftId: string) => void;
  clearDrafts: (target: InlineCommentDraftTarget) => void;
  getDrafts: (target: InlineCommentDraftTarget) => InlineCommentDraft[];
  consumeDrafts: (target: InlineCommentDraftTarget) => InlineCommentDraft[];
  restoreDrafts: (target: InlineCommentDraftTarget | InlineCommentDraftOwner, drafts: InlineCommentDraft[]) => void;
  getDraftCount: (target: InlineCommentDraftTarget) => number;
  hasDrafts: (target: InlineCommentDraftTarget) => boolean;
  clearSessionDrafts: (runtimeKey: string, directory: string, sessionId: string) => void;
}

type InlineCommentDraftStore = InlineCommentDraftState & InlineCommentDraftActions;

const MAX_SESSIONS = 50;
const MAX_PERSISTED_BYTES = 1024 * 1024;
const encoder = new TextEncoder();

type SerializedSizeIndex = {
  entries: Map<string, number>;
  total: number;
};

const serializedSizeByDrafts = new WeakMap<Record<string, InlineCommentDraft[]>, SerializedSizeIndex>();
const EMPTY_ENVELOPE_BYTES = encoder.encode(JSON.stringify({ drafts: {} })).byteLength;

export const getInlineCommentDraftKey = (runtimeKey: string, directory: string, sessionKey: string): string | null => {
  const normalizedDirectory = normalizePath(directory);
  if (!runtimeKey || !normalizedDirectory || !sessionKey) return null;
  return JSON.stringify([runtimeKey, normalizedDirectory, sessionKey]);
};

const draftKeySchema = z.tuple([z.string(), z.string(), z.string()]);

const draftKeyRuntime = (key: string): string | null => {
  try {
    return draftKeySchema.parse(JSON.parse(key))[0];
  } catch {
    return null;
  }
};

const getCurrentKey = (target: InlineCommentDraftTarget): string | null =>
  getInlineCommentDraftKey(getRuntimeKey(), target.directory, target.sessionKey);

const getOwnerKey = (target: InlineCommentDraftTarget | InlineCommentDraftOwner): string | null =>
  'runtimeKey' in target ? getInlineCommentDraftKey(target.runtimeKey, target.directory, target.sessionKey) : getCurrentKey(target);

export const diffDraftFileKey = (directory: string, path: string, readable = true) =>
  JSON.stringify([directory, readable, path]);

export const isUnresolvedDiffDraft = (draft: Pick<InlineCommentDraft, 'source' | 'fileLabel' | 'diffFileKey'>) =>
  draft.source === 'diff' && draft.diffFileKey === undefined && draft.fileLabel.includes('\\');

const serializedEntryBytes = (key: string, value: unknown): number =>
  encoder.encode(`${JSON.stringify(key)}:${JSON.stringify(value)}`).byteLength;

const indexedTotal = (entries: Map<string, number>): number => {
  let total = EMPTY_ENVELOPE_BYTES + Math.max(0, entries.size - 1);
  for (const bytes of entries.values()) total += bytes;
  return total;
};

const serializedSizeOf = (drafts: Record<string, InlineCommentDraft[]>): SerializedSizeIndex => {
  const known = serializedSizeByDrafts.get(drafts);
  if (known) return known;
  const entries = new Map<string, number>();
  for (const [key, value] of Object.entries(drafts)) entries.set(key, serializedEntryBytes(key, value));
  const index = { entries, total: indexedTotal(entries) };
  serializedSizeByDrafts.set(drafts, index);
  return index;
};

const serializedSizeAfter = (
  previous: Record<string, InlineCommentDraft[]>,
  drafts: Record<string, InlineCommentDraft[]>,
  changedKey: string,
): SerializedSizeIndex => {
  const entries = new Map(serializedSizeOf(previous).entries);
  entries.set(changedKey, serializedEntryBytes(changedKey, drafts[changedKey]));
  return { entries, total: indexedTotal(entries) };
};

const keepWritten = (
  previous: InlineCommentDraftState,
  drafts: Record<string, InlineCommentDraft[]>,
  changedKey: string,
): InlineCommentDraftState => {
  serializedSizeByDrafts.set(drafts, serializedSizeAfter(previous.drafts, drafts, changedKey));
  return { drafts };
};

const boundState = (
  previous: InlineCommentDraftState,
  drafts: Record<string, InlineCommentDraft[]>,
  changedKey: string,
): InlineCommentDraftState | null => {
  if (!(changedKey in previous.drafts) && Object.keys(drafts).length > MAX_SESSIONS) return null;
  const size = serializedSizeAfter(previous.drafts, drafts, changedKey);
  if (size.total > MAX_PERSISTED_BYTES && size.total > serializedSizeOf(previous.drafts).total) return null;
  serializedSizeByDrafts.set(drafts, size);
  return { drafts };
};

const EMPTY_PERSISTED_STATE: InlineCommentDraftState = { drafts: {} };

const persistedDraftSchema = z.object({
  id: z.string(),
  sessionKey: z.string(),
  source: z.enum(['diff', 'plan', 'file', 'preview-annotation', 'terminal', 'pr-comment', 'pr-check', 'chat-quote', 'file-quote']),
  fileLabel: z.string(),
  diffFileKey: z.string().optional(),
  startLine: z.number(),
  endLine: z.number(),
  side: z.enum(['original', 'modified']).optional(),
  code: z.string(),
  contextBefore: z.string().optional(),
  contextAfter: z.string().optional(),
  changedCode: z.string().optional(),
  language: z.string(),
  text: z.string(),
  terminalId: z.string().optional(),
  anchor: chatQuoteAnchorSchema.optional(),
  screenshot: z.string().optional(),
  provider: sourceControlProviderIdSchema.optional(),
  origin: diffCommentOriginSchema.optional(),
  composing: z.boolean().optional(),
  createdAt: z.number(),
});

export const persistedDraftEnvelopeSchema = z.object({
  drafts: z.record(z.string(), z.array(z.unknown())),
});

type PersistedDraftEnvelopeResult = z.ZodSafeParseResult<z.infer<typeof persistedDraftEnvelopeSchema>>;

export const migratePersistedDrafts = (envelope: PersistedDraftEnvelopeResult, version: number): InlineCommentDraftState => {
  if (version < 2) return EMPTY_PERSISTED_STATE;
  if (!envelope.success) return EMPTY_PERSISTED_STATE;

  const drafts: Record<string, InlineCommentDraft[]> = {};
  for (const [key, bucket] of Object.entries(envelope.data.drafts)) {
    const migrated: InlineCommentDraft[] = [];
    for (const entry of bucket) {
      const parsed = persistedDraftSchema.safeParse(entry);
      if (!parsed.success) continue;
      const draft = parsed.data;
      if (draft.source === 'terminal' && !draft.terminalId) {
        migrated.push({ ...draft, terminalId: draft.language, language: '' });
      } else {
        migrated.push(draft);
      }
    }
    if (migrated.length > 0) drafts[key] = migrated;
  }

  return { drafts };
};

const removeDraftKey = (state: InlineCommentDraftState, key: string): InlineCommentDraftState => {
  if (!(key in state.drafts)) return state;

  const drafts = { ...state.drafts };
  delete drafts[key];
  return { drafts };
};

const STORAGE_KEY = 'openchamber-inline-comment-drafts';

const persistedValueSchema = z.object({ state: z.unknown(), version: z.number().optional() });

const readPersistedDrafts = (raw: string | null): Record<string, InlineCommentDraft[]> | null => {
  if (raw === null) return {};
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return null;
  }
  const value = persistedValueSchema.safeParse(json);
  if (!value.success) return null;
  const envelope = persistedDraftEnvelopeSchema.safeParse(value.data.state);
  if (!envelope.success) return null;
  return migratePersistedDrafts(envelope, value.data.version ?? 0).drafts;
};

const persistedBucketSchema = z.array(persistedDraftSchema);

const sameAsStored = (own: InlineCommentDraft[], stored: InlineCommentDraft[]): boolean => {
  const parsed = persistedBucketSchema.safeParse(own);
  return parsed.success && JSON.stringify(parsed.data) === JSON.stringify(stored);
};

const adoptDrafts = (
  current: Record<string, InlineCommentDraft[]>,
  incoming: Record<string, InlineCommentDraft[]>,
): Record<string, InlineCommentDraft[]> | null => {
  let changed = Object.keys(current).some((key) => !(key in incoming));
  const drafts: Record<string, InlineCommentDraft[]> = {};
  for (const [key, bucket] of Object.entries(incoming)) {
    const own = current[key];
    if (own && sameAsStored(own, bucket)) {
      drafts[key] = own;
    } else {
      drafts[key] = bucket;
      changed = true;
    }
  }
  return changed ? drafts : null;
};

const deferredDraftStorage = createDeferredSafeJSONStorage<InlineCommentDraftState>();
let storedDrafts: Record<string, InlineCommentDraft[]> | undefined;
const draftStorage: PersistStorage<InlineCommentDraftState> | undefined = deferredDraftStorage && {
  ...deferredDraftStorage,
  setItem: (name, value) => {
    if (value.state.drafts === storedDrafts) return;
    storedDrafts = value.state.drafts;
    return deferredDraftStorage.setItem(name, value);
  },
};

export const useInlineCommentDraftStore = create<InlineCommentDraftStore>()(
  devtools(
    persist(
      (set, get) => ({
        drafts: {},
        addDraft: (target, draft, options) => {
          const key = getOwnerKey(target);
          if (!key || (draft.source === 'terminal' && !draft.code.trim())) return null;
          const requestedId = draft.id?.trim();
          const idIsTaken = Boolean(requestedId) && (get().drafts[key] ?? []).some((item) => item.id === requestedId);
          const id = requestedId && !idIsTaken ? requestedId : createInlineCommentDraftId();
          const nextDraft: InlineCommentDraft = { ...draft, sessionKey: target.sessionKey, id, createdAt: Date.now() };
          let storedId: string | null = null;
          set((state) => {
            const current = state.drafts[key] ?? [];
            const attached = draft.source === 'terminal' ? current.find((item) => (
              item.source === 'terminal'
              && item.fileLabel === draft.fileLabel
              && item.startLine === draft.startLine
              && item.endLine === draft.endLine
              && item.code === draft.code
            )) : undefined;
            if (attached) {
              storedId = attached.id;
              return state;
            }

            const drafts = { ...state.drafts, [key]: [...current, nextDraft] };
            const stored = options?.written ? keepWritten(state, drafts, key) : boundState(state, drafts, key);
            if (!stored) return state;
            storedId = id;
            return stored;
          });
          return storedId;
        },
        restoreWrittenDraft: (owner, draft) => get().addDraft(owner, draft, { written: true }),
        updateDraft: (target, draftId, updates) => {
          const key = getOwnerKey(target);
          if (!key) return false;
          let accepted = false;
          set((state) => {
            const current = state.drafts[key] ?? [];
            if (!current.some((draft) => draft.id === draftId)) return state;
            const bounded = boundState(
              state,
              { ...state.drafts, [key]: current.map((draft) => draft.id === draftId ? { ...draft, ...updates } : draft) },
              key,
            );
            if (!bounded) return state;
            accepted = true;
            return bounded;
          });
          return accepted;
        },
        relabelDrafts: (runtimeKey, relabel) => {
          set((state) => {
            let drafts: Record<string, InlineCommentDraft[]> | null = null;
            for (const [key, bucket] of Object.entries(state.drafts)) {
              if (draftKeyRuntime(key) !== runtimeKey) continue;
              const relabeled = bucket.map((draft) => {
                const fileLabel = relabel(draft);
                return fileLabel ? { ...draft, fileLabel } : draft;
              });
              if (relabeled.every((draft, index) => draft === bucket[index])) continue;
              drafts ??= { ...state.drafts };
              drafts[key] = relabeled;
            }
            return drafts ? { drafts } : state;
          });
        },
        migrateCommitDraftLabels: (target, hash, legacyPaths) => {
          const key = getOwnerKey(target);
          if (!key || target.runtimeKey !== getRuntimeKey() || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(hash) || !legacyPaths.size) return;
          set((state) => {
            const current = state.drafts[key] ?? [];
            const matchesCommit = (draft: InlineCommentDraft): draft is InlineCommentDraft & { origin: Extract<DiffCommentOrigin, { kind: 'commit' }> } => draft.source === 'diff'
              && draft.origin?.kind === 'commit' && draft.origin.hash === hash
              && (draft.origin.directory === undefined || draft.origin.directory === target.directory);
            const occupied = new Set(current.filter(matchesCommit).map((draft) => draft.fileLabel));
            let changed = false;
            const migrated = current.map((draft) => {
              if (!matchesCommit(draft) || draft.diffFileKey !== undefined) return draft;
              const path = legacyPaths.get(draft.fileLabel);
              if (!path || occupied.has(path)) return draft;
              changed = true;
              return {
                ...draft,
                fileLabel: path,
                diffFileKey: diffDraftFileKey(target.directory, path),
                origin: { ...draft.origin, directory: target.directory },
              };
            });
            if (!changed) return state;
            return boundState(state, { ...state.drafts, [key]: migrated }, key) ?? state;
          });
        },
        removeDraft: (target, draftId) => {
          const key = getCurrentKey(target);
          if (!key) return;
          set((state) => {
            const current = state.drafts[key] ?? [];
            const remaining = current.filter((draft) => draft.id !== draftId);
            if (remaining.length === current.length) return state;
            if (remaining.length === 0) return removeDraftKey(state, key);

            return { drafts: { ...state.drafts, [key]: remaining } };
          });
        },
        clearDrafts: (target) => {
          const key = getCurrentKey(target);
          if (!key) return;
          set((state) => removeDraftKey(state, key));
        },
        getDrafts: (target) => {
          const key = getCurrentKey(target);
          return key ? get().drafts[key] ?? EMPTY_INLINE_COMMENT_DRAFTS : EMPTY_INLINE_COMMENT_DRAFTS;
        },
        consumeDrafts: (target) => {
          const key = getCurrentKey(target);
          if (!key) return [];
          const drafts = [...(get().drafts[key] ?? [])].sort((left, right) => left.createdAt - right.createdAt);
          if (drafts.length > 0) set((state) => removeDraftKey(state, key));
          return drafts;
        },
        restoreDrafts: (target, draftsToRestore) => {
          const key = getOwnerKey(target);
          if (!key || draftsToRestore.length === 0) return;
          set((state) => {
            const current = state.drafts[key] ?? [];
            const currentIds = new Set(current.map((draft) => draft.id));
            const restored = draftsToRestore.filter((draft) => draft.sessionKey === target.sessionKey && !currentIds.has(draft.id));
            if (restored.length === 0) return state;
            return keepWritten(
              state,
              { ...state.drafts, [key]: [...restored, ...current].sort((left, right) => left.createdAt - right.createdAt) },
              key,
            );
          });
        },
        getDraftCount: (target) => get().getDrafts(target).length,
        hasDrafts: (target) => get().getDrafts(target).length > 0,
        clearSessionDrafts: (runtimeKey, directory, sessionId) => {
          const key = getInlineCommentDraftKey(runtimeKey, directory, sessionId);
          if (!key) return;
          set((state) => removeDraftKey(state, key));
        },
      }),
      {
        name: STORAGE_KEY,
        storage: draftStorage,
        version: 3,
        partialize: (state) => ({ drafts: state.drafts }),
        migrate: (persisted, version) => migratePersistedDrafts(persistedDraftEnvelopeSchema.safeParse(persisted), version),
      },
    ),
    { name: 'inline-comment-draft-store' },
  ),
);

storedDrafts = useInlineCommentDraftStore.getState().drafts;

const adoptDraftsOfOtherWindow = (event: StorageEvent): void => {
  if (event.key !== STORAGE_KEY) return;
  flushDeferredStorage();
  const raw = getSafeStorage().getItem(STORAGE_KEY);
  if (raw === null && event.newValue !== null) return;
  const incoming = readPersistedDrafts(raw);
  if (!incoming) return;
  const drafts = adoptDrafts(useInlineCommentDraftStore.getState().drafts, incoming);
  if (!drafts) return;
  storedDrafts = drafts;
  useInlineCommentDraftStore.setState({ drafts });
};

globalThis.window?.addEventListener('storage', adoptDraftsOfOtherWindow);
