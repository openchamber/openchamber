import { normalizePath } from '@/lib/pathNormalization';
import { withoutShareLinkKeys } from '@/lib/received-pages/link';
import { getDeferredSafeStorage } from '@/stores/utils/safeStorage';
import { countSyncPersistenceSerialization } from '@/sync/performance-diagnostics';

export type ChatDraftIdentity = {
  runtimeKey: string;
  directory: string;
  sessionId: string | null;
};

export type ChatDraftSnapshot = {
  text: string;
  confirmedMentions: Set<string>;
};

type PersistedChatDraft = {
  text: string;
  confirmedMentions: string[];
  touchedAt: number;
};

type PersistedChatDraftEnvelope = {
  version: 2;
  drafts: Record<string, PersistedChatDraft>;
};

export const CHAT_DRAFTS_STORAGE_KEY = 'openchamber.chatDrafts.v2';
const MAX_DRAFTS = 50;
const fallbackStorage = getDeferredSafeStorage();
const deletionListeners = new Set<(identity: ChatDraftIdentity) => void>();
const pendingDrafts = new Map<string, PersistedChatDraft | null>();
const warnedDrafts = new Set<string>();
let cachedRawEnvelope: string | null | undefined;
let cachedEnvelope: PersistedChatDraftEnvelope | undefined;
let lastReadableRaw: string | null = null;
let memoryRaw: string | null = null;
let durableStorageSeen = false;
let lastTouchedAt = 0;

export const createChatDraftIdentity = (
  runtimeKey: string,
  directory: string | null | undefined,
  sessionId: string | null,
): ChatDraftIdentity | null => {
  const normalizedDirectory = normalizePath(directory);
  if (!runtimeKey || !normalizedDirectory) return null;
  return { runtimeKey, directory: normalizedDirectory, sessionId };
};

const WORK_DRAFT_KEY_PREFIX = 'draft:';

export const workDraftComposerKey = (workDraftId: string): string => `${WORK_DRAFT_KEY_PREFIX}${workDraftId}`;

export const workDraftIdOfComposerKey = (sessionId: string | null | undefined): string | null => (
  sessionId?.startsWith(WORK_DRAFT_KEY_PREFIX) ? sessionId.slice(WORK_DRAFT_KEY_PREFIX.length) : null
);

export const isNewSessionDraftIdentity = (identity: ChatDraftIdentity): boolean => (
  identity.sessionId === null || workDraftIdOfComposerKey(identity.sessionId) !== null
);

export const getChatDraftIdentityKey = (identity: ChatDraftIdentity): string =>
  JSON.stringify([identity.runtimeKey, identity.directory, identity.sessionId]);

const getDurableStorage = (): Storage | null => {
  try {
    return globalThis.window?.localStorage ?? null;
  } catch {
    return null;
  }
};

const readRaw = (): string | null => {
  const storage = getDurableStorage();
  if (!storage) {
    if (durableStorageSeen) return memoryRaw ?? lastReadableRaw;
    return fallbackStorage.getItem(CHAT_DRAFTS_STORAGE_KEY);
  }
  durableStorageSeen = true;
  try {
    const raw = storage.getItem(CHAT_DRAFTS_STORAGE_KEY);
    lastReadableRaw = raw;
    return raw;
  } catch {
    return memoryRaw ?? lastReadableRaw;
  }
};

const removeRaw = (): void => {
  const storage = getDurableStorage();
  if (!storage) {
    if (!durableStorageSeen) fallbackStorage.removeItem(CHAT_DRAFTS_STORAGE_KEY);
    return;
  }
  try {
    storage.removeItem(CHAT_DRAFTS_STORAGE_KEY);
    lastReadableRaw = null;
  } catch {
    return;
  }
};

const withPendingDrafts = (envelope: PersistedChatDraftEnvelope): PersistedChatDraftEnvelope => {
  if (pendingDrafts.size === 0) return envelope;
  const drafts = { ...envelope.drafts };
  for (const [key, draft] of pendingDrafts) {
    if (draft) drafts[key] = draft;
    else delete drafts[key];
  }
  return { version: 2, drafts };
};

const readDurableEnvelope = (): PersistedChatDraftEnvelope => {
  const raw = readRaw();
  if (raw === cachedRawEnvelope && cachedEnvelope) return cachedEnvelope;
  if (raw === null) {
    cachedRawEnvelope = null;
    cachedEnvelope = { version: 2, drafts: {} };
    return cachedEnvelope;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<PersistedChatDraftEnvelope>;
    if (parsed.version !== 2 || !parsed.drafts || typeof parsed.drafts !== 'object' || Array.isArray(parsed.drafts)) {
      cachedRawEnvelope = raw;
      cachedEnvelope = { version: 2, drafts: {} };
      return cachedEnvelope;
    }
    const drafts: Record<string, PersistedChatDraft> = {};
    for (const [key, value] of Object.entries(parsed.drafts)) {
      if (!value || typeof value !== 'object') continue;
      const draft = value as Partial<PersistedChatDraft>;
      if (typeof draft.text !== 'string' || !Array.isArray(draft.confirmedMentions) || typeof draft.touchedAt !== 'number') continue;
      if (draft.touchedAt > lastTouchedAt) lastTouchedAt = draft.touchedAt;
      drafts[key] = {
        text: draft.text,
        confirmedMentions: draft.confirmedMentions.filter((mention): mention is string => typeof mention === 'string'),
        touchedAt: draft.touchedAt,
      };
    }
    cachedRawEnvelope = raw;
    cachedEnvelope = { version: 2, drafts };
    return cachedEnvelope;
  } catch {
    removeRaw();
    cachedRawEnvelope = raw;
    cachedEnvelope = { version: 2, drafts: {} };
    return cachedEnvelope;
  }
};

const readEnvelope = (): PersistedChatDraftEnvelope => withPendingDrafts(readDurableEnvelope());

const isQuotaError = (error: Error | DOMException): boolean => (
  error.name === 'QuotaExceededError' || error.name === 'NS_ERROR_DOM_QUOTA_REACHED' || /quota/i.test(error.message)
);

const serialize = (envelope: PersistedChatDraftEnvelope): string => {
  const serialized = JSON.stringify(envelope);
  countSyncPersistenceSerialization(serialized);
  return serialized;
};

const remember = (serialized: string, envelope: PersistedChatDraftEnvelope, changedKey: string): void => {
  cachedRawEnvelope = serialized;
  cachedEnvelope = envelope;
  if (durableStorageSeen) lastReadableRaw = serialized;
  memoryRaw = null;
  pendingDrafts.delete(changedKey);
  warnedDrafts.delete(changedKey);
  for (const [key, draft] of pendingDrafts) {
    if (draft ? envelope.drafts[key] === draft : !(key in envelope.drafts)) {
      pendingDrafts.delete(key);
      warnedDrafts.delete(key);
    }
  }
};

const keepPending = (key: string, envelope: PersistedChatDraftEnvelope, serialized: string): void => {
  pendingDrafts.set(key, envelope.drafts[key] ?? null);
  const edits = [...pendingDrafts].filter((entry): entry is [string, PersistedChatDraft] => entry[1] !== null);
  if (edits.length > MAX_DRAFTS) {
    const oldest = edits.filter(([entryKey]) => entryKey !== key).sort((left, right) => left[1].touchedAt - right[1].touchedAt)[0];
    if (oldest) {
      pendingDrafts.delete(oldest[0]);
      warnedDrafts.delete(oldest[0]);
    }
  }
  memoryRaw = serialized;
  if (warnedDrafts.has(key)) return;
  warnedDrafts.add(key);
  console.warn('Chat draft could not be saved locally; keeping it in memory');
};

const withoutOtherPendingDrafts = (
  envelope: PersistedChatDraftEnvelope,
  durableEnvelope: PersistedChatDraftEnvelope,
  changedKey: string,
): PersistedChatDraftEnvelope | null => {
  const drafts = { ...envelope.drafts };
  let removed = false;
  for (const [key, draft] of pendingDrafts) {
    if (key === changedKey || !draft || drafts[key] !== draft) continue;
    const durable = durableEnvelope.drafts[key];
    if (durable) drafts[key] = durable;
    else delete drafts[key];
    removed = true;
  }
  return removed ? { version: 2, drafts } : null;
};

const writeEnvelope = (
  envelope: PersistedChatDraftEnvelope,
  durableEnvelope: PersistedChatDraftEnvelope,
  changedKey: string,
): void => {
  const serialized = serialize(envelope);
  const storage = getDurableStorage();
  if (!storage) {
    if (durableStorageSeen) {
      keepPending(changedKey, envelope, serialized);
      return;
    }
    fallbackStorage.setItem(CHAT_DRAFTS_STORAGE_KEY, serialized);
    remember(serialized, envelope, changedKey);
    return;
  }

  try {
    storage.setItem(CHAT_DRAFTS_STORAGE_KEY, serialized);
    remember(serialized, envelope, changedKey);
    return;
  } catch (error) {
    if (!(error instanceof Error || error instanceof DOMException) || !isQuotaError(error)) {
      keepPending(changedKey, envelope, serialized);
      return;
    }
  }

  let retry = envelope;
  const withoutPending = withoutOtherPendingDrafts(envelope, durableEnvelope, changedKey);
  if (withoutPending) {
    const candidateSerialized = serialize(withoutPending);
    retry = withoutPending;
    if (candidateSerialized !== serialized) {
      try {
        storage.setItem(CHAT_DRAFTS_STORAGE_KEY, candidateSerialized);
        remember(candidateSerialized, retry, changedKey);
        return;
      } catch (error) {
        if (!(error instanceof Error || error instanceof DOMException) || !isQuotaError(error)) {
          keepPending(changedKey, envelope, serialized);
          return;
        }
      }
    }
  }

  if (!(changedKey in retry.drafts)) {
    keepPending(changedKey, envelope, serialized);
    return;
  }
  const oldest = Object.entries(retry.drafts)
    .filter(([key]) => key !== changedKey)
    .sort((left, right) => left[1].touchedAt - right[1].touchedAt);
  const drafts = { ...retry.drafts };
  for (const [key] of oldest) {
    delete drafts[key];
    const candidate = { version: 2, drafts } as const;
    const candidateSerialized = serialize(candidate);
    try {
      storage.setItem(CHAT_DRAFTS_STORAGE_KEY, candidateSerialized);
      remember(candidateSerialized, candidate, changedKey);
      console.warn('Chat draft storage was full; removed oldest drafts to keep the current draft');
      return;
    } catch (error) {
      if (!(error instanceof Error || error instanceof DOMException) || !isQuotaError(error)) break;
    }
  }
  keepPending(changedKey, envelope, serialized);
};

export const readChatDraft = (identity: ChatDraftIdentity | null): ChatDraftSnapshot => {
  if (!identity) return { text: '', confirmedMentions: new Set() };
  const persisted = readEnvelope().drafts[getChatDraftIdentityKey(identity)];
  return persisted
    ? { text: persisted.text, confirmedMentions: new Set(persisted.confirmedMentions) }
    : { text: '', confirmedMentions: new Set() };
};

const ownSlotWorkDrafts = new Set<string>();

export const keepWorkDraftOwnSlot = (workDraftId: string): void => {
  ownSlotWorkDrafts.add(workDraftId);
};

export const workDraftKeepsOwnSlot = (workDraftId: string | null | undefined): boolean => (
  Boolean(workDraftId && ownSlotWorkDrafts.has(workDraftId))
);

export const readChatDraftClaimingFolderDraft = (identity: ChatDraftIdentity | null): ChatDraftSnapshot => {
  const saved = readChatDraft(identity);
  const workDraftId = workDraftIdOfComposerKey(identity?.sessionId);
  if (!identity || workDraftId === null || saved.text || workDraftKeepsOwnSlot(workDraftId)) return saved;
  const folderIdentity = { ...identity, sessionId: null };
  const folderDraft = readChatDraft(folderIdentity);
  if (!folderDraft.text) return saved;
  writeChatDraft(identity, folderDraft.text, folderDraft.confirmedMentions);
  clearChatDraft(folderIdentity);
  return folderDraft;
};

export const writeChatDraft = (
  identity: ChatDraftIdentity | null,
  text: string,
  confirmedMentions: Iterable<string>,
): void => {
  if (!identity) return;
  text = withoutShareLinkKeys(text);
  const durableEnvelope = readDurableEnvelope();
  const envelope = withPendingDrafts(durableEnvelope);
  const key = getChatDraftIdentityKey(identity);
  const mentions = Array.from(new Set(confirmedMentions));
  const drafts = { ...envelope.drafts };
  if (!text && mentions.length === 0) {
    if (!(key in drafts) && !pendingDrafts.has(key)) return;
    delete drafts[key];
  } else {
    lastTouchedAt = Math.max(Date.now(), lastTouchedAt + 1);
    drafts[key] = { text, confirmedMentions: mentions, touchedAt: lastTouchedAt };
  }

  const capExceeded = Object.keys(drafts).length > MAX_DRAFTS;
  const retained = Object.entries(drafts)
    .filter(([entryKey]) => entryKey !== key)
    .sort((left, right) => {
      if (capExceeded) {
        const leftDurable = durableEnvelope.drafts[left[0]];
        const rightDurable = durableEnvelope.drafts[right[0]];
        if (Boolean(leftDurable) !== Boolean(rightDurable)) return leftDurable ? -1 : 1;
        if (leftDurable && rightDurable) return rightDurable.touchedAt - leftDurable.touchedAt;
      }
      return right[1].touchedAt - left[1].touchedAt;
    });
  if (key in drafts) retained.unshift([key, drafts[key]]);
  writeEnvelope({ version: 2, drafts: Object.fromEntries(retained.slice(0, MAX_DRAFTS)) }, durableEnvelope, key);
};

export const clearChatDraft = (identity: ChatDraftIdentity, notify = false): void => {
  writeChatDraft(identity, '', []);
  if (notify) deletionListeners.forEach((listener) => listener(identity));
};

export const subscribeChatDraftDeletion = (listener: (identity: ChatDraftIdentity) => void): (() => void) => {
  deletionListeners.add(listener);
  return () => deletionListeners.delete(listener);
};
