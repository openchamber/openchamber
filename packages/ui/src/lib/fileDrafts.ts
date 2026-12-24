import { create } from 'zustand';

import { getRuntimeKey } from '@/lib/runtime-switch';
import type { FileTextEncoding } from '@/lib/api/files-api';
import type { CommentAnchorInput } from '@/lib/commentAnchor';
import { rebaseMovedPath, subscribeToFilePathMoves } from '@/lib/filePathMoves';
import type { InlineCommentDraftTarget } from '@/stores/useInlineCommentDraftStore';

export type FileDraft = {
  runtimeKey: string;
  path: string;
  draft: string;
  lineEnding: '\n' | '\r\n';
  encoding?: FileTextEncoding;
};

type PendingDraftClose = {
  paths: string[];
  close: () => void;
};

type FileDraftsState = {
  drafts: Record<string, FileDraft>;
  pendingClose: PendingDraftClose | null;
};

type FileDraftSaver = (path: string) => Promise<boolean>;

export const useFileDraftsStore = create<FileDraftsState>()(() => ({ drafts: {}, pendingClose: null }));

let autoSaver: FileDraftSaver | null = null;
const fileWrites = new Map<string, Promise<unknown>>();

const comparablePath = (path: string): string => {
  const slashed = path.replace(/\\/g, '/');
  return /^[A-Za-z]:\//.test(slashed) ? slashed.toLowerCase() : slashed;
};

const draftKey = (runtimeKey: string, path: string): string => JSON.stringify([runtimeKey, comparablePath(path)]);

export const fileDraftKey = (path: string): string => draftKey(getRuntimeKey(), path);

export const queueFileWrite = <T>(path: string, write: () => Promise<T>): Promise<T> => {
  const key = fileDraftKey(path);
  const queued = (fileWrites.get(key) ?? Promise.resolve()).catch(() => undefined).then(write);
  const settled = queued.catch(() => undefined);
  fileWrites.set(key, settled);
  void settled.then(() => {
    if (fileWrites.get(key) === settled) fileWrites.delete(key);
  });
  return queued;
};

export const readFileDraft = (path: string): FileDraft | null => useFileDraftsStore.getState().drafts[fileDraftKey(path)] ?? null;

export const listFileDrafts = (): FileDraft[] => {
  const runtimeKey = getRuntimeKey();
  return Object.values(useFileDraftsStore.getState().drafts).filter((entry) => entry.runtimeKey === runtimeKey);
};

export const keepFileDraft = (path: string, entry: Omit<FileDraft, 'runtimeKey' | 'path'>): void => {
  const runtimeKey = getRuntimeKey();
  const key = draftKey(runtimeKey, path);
  useFileDraftsStore.setState((state) => ({ drafts: { ...state.drafts, [key]: { ...entry, runtimeKey, path } } }));
};

export const discardFileDrafts = (paths: readonly string[], onlyIf?: FileDraft): void => {
  const keys = paths.map(fileDraftKey);
  const { drafts } = useFileDraftsStore.getState();
  if (!keys.some((key) => drafts[key] && (!onlyIf || drafts[key] === onlyIf))) return;
  useFileDraftsStore.setState((state) => {
    const next = { ...state.drafts };
    for (const key of keys) {
      if (!onlyIf || next[key] === onlyIf) delete next[key];
    }
    return { drafts: next };
  });
};

export const discardFileDraftsUnder = (path: string): void => {
  const root = comparablePath(path);
  const gone = listFileDrafts().filter((entry) => {
    const candidate = comparablePath(entry.path);
    return candidate === root || candidate.startsWith(`${root}/`);
  });
  if (gone.length > 0) discardFileDrafts(gone.map((entry) => entry.path));
  settleWaitingComments(getRuntimeKey(), path, null);
};

export type WaitingComment = CommentAnchorInput & {
  runtimeKey: string;
  text: string;
  images?: ReadonlyMap<string, File>;
  from?: number;
  editing?: { draftId: string; target: InlineCommentDraftTarget };
};

type WaitingCommentEntry = WaitingComment & { path: string; slot: string };

const waitingComments = new Map<string, WaitingCommentEntry>();
const filePathChanges: Array<{ runtimeKey: string; from: string; to: string | null }> = [];

const waitingCommentKey = (runtimeKey: string, path: string, slot: string, target?: InlineCommentDraftTarget): string => (
  JSON.stringify([runtimeKey, comparablePath(path), slot, target?.directory, target?.sessionKey])
);

export const filePathChangeCount = (): number => filePathChanges.length;

const settleWaitingComments = (runtimeKey: string, from: string, to: string | null): void => {
  filePathChanges.push({ runtimeKey, from, to });
  for (const [key, entry] of [...waitingComments]) {
    const moved = entry.runtimeKey === runtimeKey ? rebaseMovedPath(entry.path, from, to ?? from) : null;
    if (moved === null) continue;
    waitingComments.delete(key);
    if (to !== null) waitingComments.set(waitingCommentKey(runtimeKey, moved, entry.slot, entry.editing?.target), { ...entry, path: moved });
  }
};

export const keepWaitingComment = (path: string, slot: string, comment: WaitingComment, since: number): void => {
  const { runtimeKey } = comment;
  let current: string | null = path;
  for (const change of filePathChanges.slice(since)) {
    const moved: string | null = current && change.runtimeKey === runtimeKey ? rebaseMovedPath(current, change.from, change.to ?? change.from) : null;
    if (moved !== null) current = change.to && moved;
  }
  if (!current) return;
  waitingComments.set(waitingCommentKey(runtimeKey, current, slot, comment.editing?.target), { ...comment, path: current, slot });
};

export const waitingCommentImageNames = (): string[] => [...waitingComments.values()].flatMap((entry) => [...entry.images?.keys() ?? []]);

export const takeWaitingComment = (path: string, slot: string, target: InlineCommentDraftTarget | null): WaitingComment | null => {
  const runtimeKey = getRuntimeKey();
  for (const key of [target && waitingCommentKey(runtimeKey, path, slot, target), waitingCommentKey(runtimeKey, path, slot)]) {
    const comment = key ? waitingComments.get(key) : undefined;
    if (key && comment) {
      waitingComments.delete(key);
      return comment;
    }
  }
  return null;
};

subscribeToFilePathMoves(({ runtimeKey, from, to }) => {
  settleWaitingComments(runtimeKey, from, to);
  useFileDraftsStore.setState((state) => {
    let moved = false;
    const next: Record<string, FileDraft> = {};
    for (const [key, entry] of Object.entries(state.drafts)) {
      const target = entry.runtimeKey === runtimeKey ? rebaseMovedPath(entry.path, from, to) : null;
      if (!target) {
        next[key] = entry;
        continue;
      }
      moved = true;
      next[draftKey(runtimeKey, target)] = { ...entry, path: target };
    }
    return moved ? { drafts: next } : state;
  });
});

export const registerFileDraftAutoSaver = (saver: FileDraftSaver): (() => void) => {
  autoSaver = saver;
  return () => {
    if (autoSaver === saver) autoSaver = null;
  };
};

const askBeforeClosing = (paths: string[], close: () => void): void => {
  useFileDraftsStore.setState({ pendingClose: { paths, close } });
};

export const closeFilesKeepingDrafts = (paths: readonly string[], close: () => void): void => {
  const unsaved = paths.filter((path) => readFileDraft(path));
  if (unsaved.length === 0) {
    close();
    return;
  }
  const saver = autoSaver;
  if (!saver) {
    askBeforeClosing(unsaved, close);
    return;
  }
  void Promise.all(unsaved.map(saver)).then(() => {
    const stillUnsaved = unsaved.filter((path) => readFileDraft(path));
    if (stillUnsaved.length === 0) close();
    else askBeforeClosing(stillUnsaved, close);
  });
};

export const settlePendingDraftClose = (): void => {
  useFileDraftsStore.setState({ pendingClose: null });
};
