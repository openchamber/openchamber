import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { sessionEvents } from '@/lib/sessionEvents';
import {
  isReviewedFile,
  isUnverifiedEscapedMark,
  mergeReviewedFingerprint,
  reviewedFilesScopeKey,
  type ReviewedFileFingerprint,
} from '@/lib/reviewedFiles';
import { createDeferredSafeJSONStorage } from './utils/safeStorage';

const REVIEWED_FILES_STORAGE_KEY = 'openchamber.reviewed-files.v1';
const MAX_PERSISTED_SCOPES = 40;
const WORKING_TREE_SCOPES = ['working', 'staged'] as const;

interface ReviewedScopeRecord {
  updatedAt: number;
  files: Record<string, ReviewedFileFingerprint>;
}

const EMPTY_FILES: Readonly<Record<string, ReviewedFileFingerprint>> = Object.freeze({});

// A filename cannot contain NUL. Keep the literal file's new mark beside an
// unresolved legacy record without changing the latter's key or fingerprint.
const literalReviewKey = (path: string) => `\0${path}`;
const literalPath = (key: string) => key.startsWith('\0') ? key.slice(1) : undefined;

export const readReviewedFile = (files: Readonly<Record<string, ReviewedFileFingerprint>> | undefined, path: string) =>
  files?.[literalReviewKey(path)] ?? files?.[path];

const activeReviewKey = (files: Readonly<Record<string, ReviewedFileFingerprint>>, path: string) => {
  const stored = files[path];
  return Object.hasOwn(files, literalReviewKey(path)) || (stored && isUnverifiedEscapedMark(path, stored))
    ? literalReviewKey(path)
    : path;
};

const trimScopes = (
  scopes: Record<string, ReviewedScopeRecord>,
): Record<string, ReviewedScopeRecord> => {
  const entries = Object.entries(scopes).filter(([, record]) => Object.keys(record.files).length > 0);
  if (entries.length <= MAX_PERSISTED_SCOPES) {
    return Object.fromEntries(entries);
  }
  entries.sort((a, b) => b[1].updatedAt - a[1].updatedAt);
  return Object.fromEntries(entries.slice(0, MAX_PERSISTED_SCOPES));
};

type ReviewedFilesState = {
  scopes: Record<string, ReviewedScopeRecord>;
  markReviewed: (scopeKey: string, path: string, fingerprint: ReviewedFileFingerprint) => void;
  unmarkReviewed: (scopeKey: string, path: string) => void;
  toggleReviewed: (scopeKey: string, path: string, fingerprint: ReviewedFileFingerprint) => boolean;
  reconcileScope: (
    scopeKey: string,
    currentFiles: ReadonlyMap<string, ReviewedFileFingerprint>,
    options?: { pruneMissing?: boolean; legacyPaths?: ReadonlyMap<string, string> },
  ) => string[];
  invalidateWorkingTreePaths: (runtimeKey: string, directory: string, paths: readonly string[]) => void;
  clearScope: (scopeKey: string) => void;
};

export const useReviewedFilesStore = create<ReviewedFilesState>()(
  persist(
    (set, get) => ({
      scopes: {},

      markReviewed: (scopeKey, path, fingerprint) => {
        if (!scopeKey || !path) return;
        set((state) => {
          const existing = state.scopes[scopeKey];
          const files = existing?.files ?? EMPTY_FILES;
          const nextFiles = { ...files, [activeReviewKey(files, path)]: { ...fingerprint } };
          const nextScopes = trimScopes({
            ...state.scopes,
            [scopeKey]: { updatedAt: Date.now(), files: nextFiles },
          });
          return { scopes: nextScopes };
        });
      },

      unmarkReviewed: (scopeKey, path) => {
        if (!scopeKey || !path) return;
        set((state) => {
          const existing = state.scopes[scopeKey];
          if (!existing) return state;
          const key = activeReviewKey(existing.files, path);
          if (!Object.hasOwn(existing.files, key)) return state;
          const nextFiles = { ...existing.files };
          delete nextFiles[key];
          const nextScopes = { ...state.scopes };
          if (Object.keys(nextFiles).length === 0) {
            delete nextScopes[scopeKey];
          } else {
            nextScopes[scopeKey] = { updatedAt: Date.now(), files: nextFiles };
          }
          return { scopes: nextScopes };
        });
      },

      toggleReviewed: (scopeKey, path, fingerprint) => {
        if (!scopeKey || !path) return false;
        const existing = readReviewedFile(get().scopes[scopeKey]?.files ?? EMPTY_FILES, path);
        if (existing && isReviewedFile(path, existing, fingerprint)) {
          get().unmarkReviewed(scopeKey, path);
          return false;
        }
        get().markReviewed(scopeKey, path, fingerprint);
        return true;
      },

      reconcileScope: (scopeKey, currentFiles, options) => {
        if (!scopeKey) return [];
        const existing = get().scopes[scopeKey];
        if (!existing) return [];

        const pruneMissing = options?.pruneMissing === true;
        const invalidated: string[] = [];
        let changed = false;
        const nextFiles = { ...existing.files };

        for (const [key, stored] of Object.entries(existing.files)) {
          const literal = literalPath(key);
          const path = literal ?? key;
          const unverified = literal === undefined && isUnverifiedEscapedMark(path, stored);
          const current = currentFiles.get(path);
          if (!current) {
            const destination = options?.legacyPaths?.get(path);
            const confirmed = destination ? currentFiles.get(destination) : undefined;
            if (unverified && destination && confirmed && !readReviewedFile(existing.files, destination)
              && stored.meta === undefined && stored.patchHash === undefined
              && stored.walkthroughHash === confirmed.walkthroughHash) {
              nextFiles[destination] = confirmed;
              delete nextFiles[key];
              changed = true;
            } else if (pruneMissing && !unverified && !path.includes('\0')) {
              // Changes cannot tell a missing legacy spelling from a different file.
              delete nextFiles[key];
              changed = true;
            }
            continue;
          }
          if (unverified && Object.hasOwn(existing.files, literalReviewKey(path))) continue;
          if (!isReviewedFile(path, stored, current)) {
            if (unverified) continue;
            changed = true;
            invalidated.push(path);
            delete nextFiles[key];
            continue;
          }
          const merged = mergeReviewedFingerprint(stored, current);
          if (merged) {
            changed = true;
            nextFiles[key] = merged;
          }
        }

        if (!changed) return [];

        set((state) => {
          const latest = state.scopes[scopeKey];
          if (latest !== existing) {
            const mergedFiles = { ...(latest?.files ?? {}) };
            for (const path of invalidated) delete mergedFiles[activeReviewKey(mergedFiles, path)];
            const nextScopes = { ...state.scopes };
            if (Object.keys(mergedFiles).length === 0) delete nextScopes[scopeKey];
            else nextScopes[scopeKey] = { updatedAt: Date.now(), files: mergedFiles };
            return { scopes: nextScopes };
          }
          const nextScopes = { ...state.scopes };
          if (Object.keys(nextFiles).length === 0) {
            delete nextScopes[scopeKey];
          } else {
            nextScopes[scopeKey] = { updatedAt: existing.updatedAt, files: nextFiles };
          }
          return { scopes: nextScopes };
        });

        return invalidated;
      },

      invalidateWorkingTreePaths: (runtimeKey, directory, paths) => {
        if (!directory || paths.length === 0) return;
        const pathSet = new Set(paths);
        set((state) => {
          let changed = false;
          const nextScopes = { ...state.scopes };
          for (const scope of WORKING_TREE_SCOPES) {
            const key = reviewedFilesScopeKey(runtimeKey, directory, { kind: 'working-tree', scope });
            const existing = nextScopes[key];
            if (!existing) continue;
            let scopeChanged = false;
            const nextFiles = { ...existing.files };
            for (const path of pathSet) {
              const markKey = activeReviewKey(nextFiles, path);
              if (Object.hasOwn(nextFiles, markKey)) {
                delete nextFiles[markKey];
                scopeChanged = true;
              }
            }
            if (!scopeChanged) continue;
            changed = true;
            if (Object.keys(nextFiles).length === 0) {
              delete nextScopes[key];
            } else {
              nextScopes[key] = { updatedAt: Date.now(), files: nextFiles };
            }
          }
          return changed ? { scopes: nextScopes } : state;
        });
      },

      clearScope: (scopeKey) => {
        if (!scopeKey) return;
        set((state) => {
          if (!(scopeKey in state.scopes)) return state;
          const nextScopes = { ...state.scopes };
          delete nextScopes[scopeKey];
          return { scopes: nextScopes };
        });
      },
    }),
    {
      name: REVIEWED_FILES_STORAGE_KEY,
      storage: createDeferredSafeJSONStorage(),
      partialize: (state) => ({ scopes: state.scopes }),
    },
  ),
);

export const selectReviewedFilesForScope = (
  scopeKey: string | null,
) => (state: ReviewedFilesState): Readonly<Record<string, ReviewedFileFingerprint>> =>
  (scopeKey ? state.scopes[scopeKey]?.files : undefined) ?? EMPTY_FILES;

sessionEvents.onGitRefreshHint((hint) => {
  if (!hint.paths?.length) return;
  useReviewedFilesStore.getState().invalidateWorkingTreePaths(getRuntimeKey(), hint.directory, hint.paths);
});

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key !== REVIEWED_FILES_STORAGE_KEY) return;
    void useReviewedFilesStore.persist.rehydrate();
  });
}
