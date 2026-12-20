import { create } from 'zustand';
import { devtools } from 'zustand/middleware';
import type { Snippet } from '@/types/snippet';
import { opencodeClient } from '@/lib/opencode/client';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useDirectoryStore } from '@/stores/useDirectoryStore';
import { captureRuntimeInstance, getRuntimeKey } from '@/lib/runtime-switch';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { captureSettingsDirectory, settingsTarget, useSettingsTarget } from '@/lib/settings/machine-target';
import { isVSCodeRuntime } from '@/lib/desktop';

export type SnippetScope = 'global' | 'project';

export interface SnippetDraft {
  name: string;
  scope: SnippetScope;
  content?: string;
  aliases?: string[];
  description?: string;
}

type SnippetWriteResult = { ok: true } | { ok: false; reason: 'taken' | 'failed' | 'stale' };
type SnippetDeleteResult = 'deleted' | 'failed' | 'stale';

export interface SnippetQuickCreate {
  name?: string;
  content: string;
  directory?: string | null;
  onSaved?: (name: string) => void;
}

interface SnippetQuickCreateDraft {
  name: string;
  content: string;
  scope: SnippetScope;
}

interface SnippetsStore {
  snippets: Snippet[];
  snippetsByDirectory: Record<string, Snippet[]>;
  isLoading: boolean;
  selectedSnippetName: string | null;
  snippetDraft: SnippetDraft | null;
  hasUnsavedChanges: boolean;
  editorDraft: SnippetDraft | null;
  setEditorDraft: (draft: SnippetDraft | null) => void;
  quickCreate: SnippetQuickCreate | null;
  quickCreateDraft: SnippetQuickCreateDraft | null;
  quickCreateId: number;
  quickCreateSaving: boolean;

  setSelectedSnippet: (name: string | null) => void;
  setSnippetDraft: (draft: SnippetDraft | null) => void;
  setHasUnsavedChanges: (value: boolean) => void;
  openQuickCreate: (request: SnippetQuickCreate) => void;
  setQuickCreateDraft: (draft: SnippetQuickCreateDraft) => void;
  setQuickCreateSaving: (saving: boolean, expectedId: number) => void;
  closeQuickCreate: (expectedId?: number) => void;
  loadSnippets: (directory?: string | null) => Promise<boolean>;
  createSnippet: (name: string, content: string, options?: { aliases?: string[]; description?: string; scope?: SnippetScope; directory?: string | null }) => Promise<SnippetWriteResult>;
  updateSnippet: (name: string, updates: { name?: string; scope?: SnippetScope; content?: string; aliases?: string[]; description?: string }) => Promise<SnippetWriteResult>;
  deleteSnippet: (name: string) => Promise<SnippetDeleteResult>;
  expandText: (text: string, directory?: string | null) => Promise<string>;
  previewSnippet: (content: string) => Promise<string>;
  getSnippetByName: (name: string) => Snippet | undefined;
  invalidateRegistry: () => void;
  resetForRuntimeSwitch: () => void;
}

const EMPTY_SNIPPETS: Snippet[] = [];
const writeFailure = (status: number): SnippetWriteResult => ({ ok: false, reason: status === 409 ? 'taken' : 'failed' });

const SNIPPETS_LOAD_CACHE_TTL_MS = 5000;

const SNIPPET_TOKEN = /#([a-z0-9_-]+)/gi;
const HAS_SNIPPET_TOKEN = /#[a-z0-9_-]+/i;

const scopeKey = (runtimeKey: string, directory: string | null): string => `${runtimeKey}\0${directory ?? ''}`;

const normalizeDirectoryInput = (directory: string | null | undefined): string | null => {
  const trimmed = directory?.trim();
  return trimmed ? trimmed : null;
};

const namesKnownSnippet = (text: string, snippets: readonly Snippet[]): boolean => {
  const triggers = new Set<string>();
  for (const snippet of snippets) {
    triggers.add(snippet.name.toLowerCase());
    for (const alias of snippet.aliases ?? []) triggers.add(alias.toLowerCase());
  }
  for (const match of text.matchAll(SNIPPET_TOKEN)) {
    if (triggers.has(match[1].toLowerCase())) return true;
  }
  return false;
};

export const selectSnippetsForDirectory = (
  state: Pick<SnippetsStore, 'snippets' | 'snippetsByDirectory'>,
  directory: string | null | undefined,
): Snippet[] => {
  if (directory === undefined) return state.snippets;
  return state.snippetsByDirectory[scopeKey(getRuntimeKey(), normalizeDirectoryInput(directory))] ?? EMPTY_SNIPPETS;
};

const getRequestDirectory = (): string | null => {
  try {
    const sessionDirectory = useSessionUIStore.getState().currentSessionDirectory;
    if (sessionDirectory?.trim()) return sessionDirectory.trim();
    const currentDirectory = useDirectoryStore.getState().currentDirectory;
    if (currentDirectory?.trim()) return currentDirectory.trim();
    const clientDir = opencodeClient.getDirectory();
    if (clientDir?.trim()) return clientDir.trim();
    const activeProject = useProjectsStore.getState().getActiveProject?.();
    if (activeProject?.path?.trim()) return activeProject.path.trim();
  } catch (error) {
    console.warn('[SnippetsStore] Error resolving config directory:', error);
  }
  return null;
};

const fetchSnippetsList = async (directory: string | null, isCurrentVisit: () => boolean): Promise<Snippet[]> => {
  const queryParams = directory ? `?directory=${encodeURIComponent(directory)}` : '';
  const response = await runtimeFetch(`/api/config/snippets${queryParams}`, {
    headers: { 'Cache-Control': 'no-cache' },
    signal: new AbortController().signal,
    isCurrentVisit,
  });
  if (!response.ok) throw new Error('Failed to load snippets');
  return response.json();
};

const requestExpansion = async (
  directory: string | null,
  body: { text: string } | { content: string },
  isCurrentVisit: () => boolean,
): Promise<string | undefined> => {
  const headers = new Headers({ 'Content-Type': 'application/json' });
  const queryParams = directory ? `?directory=${encodeURIComponent(directory)}` : '';
  const response = await runtimeFetch(`/api/config/snippets/expand${queryParams}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    isCurrentVisit,
  });
  if (!response.ok) throw new Error((await response.json().catch(() => null))?.error || 'Failed to expand snippets');
  return (await response.json()).text;
};

function createSnippetsStore(directoryOf: () => string | null, afterWrite?: () => void, hasCheckout?: () => boolean) {
  let registryGeneration = 0;
  let latestDefaultLoadId = 0;
  const loadedAtByKey = new Map<string, number>();
  const inFlightByKey = new Map<string, Promise<Snippet[]>>();
  let listedKey: string | undefined;

  const isDefaultDirectory = (directory: string | null): boolean => {
    try {
      return directoryOf() === directory;
    } catch {
      return false;
    }
  };

  const isKeyCurrent = (key: string): boolean => {
    const loadedAt = loadedAtByKey.get(key);
    return loadedAt !== undefined && Date.now() - loadedAt < SNIPPETS_LOAD_CACHE_TTL_MS;
  };

  const invalidateRegistry = () => {
    registryGeneration += 1;
    loadedAtByKey.clear();
    inFlightByKey.clear();
  };

  const fetchList = (key: string, directory: string | null, runtimeActive: () => boolean): Promise<Snippet[]> => {
    const existing = inFlightByKey.get(key);
    if (existing) return existing;
    const request = fetchSnippetsList(directory, runtimeActive).finally(() => {
      if (inFlightByKey.get(key) === request) inFlightByKey.delete(key);
    });
    inFlightByKey.set(key, request);
    return request;
  };

  const expand = async (
    directory: string | null,
    body: { text: string } | { content: string },
    runtimeActive: () => boolean,
  ): Promise<string | undefined> => {
    const generation = registryGeneration;
    const text = await requestExpansion(directory, body, runtimeActive);
    return runtimeActive() && generation !== registryGeneration ? expand(directory, body, runtimeActive) : text;
  };

  return create<SnippetsStore>()(
  devtools(
    (set, get) => ({
      snippets: [],
      snippetsByDirectory: {},
      isLoading: false,
      selectedSnippetName: null,
      snippetDraft: null,
      hasUnsavedChanges: false,
      editorDraft: null,
      setEditorDraft: (editorDraft) => set({ editorDraft }),
      quickCreate: null,
      quickCreateDraft: null,
      quickCreateId: 0,
      quickCreateSaving: false,
      invalidateRegistry,
      resetForRuntimeSwitch: () => {
        invalidateRegistry();
        latestDefaultLoadId += 1;
        listedKey = undefined;
        set({
          snippets: [],
          snippetsByDirectory: {},
          isLoading: false,
          selectedSnippetName: null,
          snippetDraft: null,
          hasUnsavedChanges: false,
          editorDraft: null,
          quickCreate: null,
          quickCreateDraft: null,
          quickCreateSaving: false,
        });
      },

      setSelectedSnippet: (name) => set((state) => name === state.selectedSnippetName ? state : { selectedSnippetName: name, editorDraft: null }),
      setSnippetDraft: (draft) => set({ snippetDraft: draft }),
      setHasUnsavedChanges: (value) => set({ hasUnsavedChanges: value }),
      openQuickCreate: (request) => set((state) => ({ quickCreate: request, quickCreateDraft: null, quickCreateId: state.quickCreateId + 1, quickCreateSaving: false })),
      setQuickCreateDraft: (quickCreateDraft) => set({ quickCreateDraft }),
      setQuickCreateSaving: (saving, expectedId) => set((state) => (
        state.quickCreateId === expectedId ? { quickCreateSaving: saving } : state
      )),
      closeQuickCreate: (expectedId) => set((state) => (
        expectedId === undefined || state.quickCreateId === expectedId ? { quickCreate: null, quickCreateDraft: null, quickCreateSaving: false } : state
      )),

      loadSnippets: async (directoryOverride) => {
        const runtimeActive = captureRuntimeInstance();
        const explicit = directoryOverride !== undefined;
        let directory: string | null;
        try {
          directory = explicit ? normalizeDirectoryInput(directoryOverride) : directoryOf();
        } catch {
          set({ isLoading: false });
          return false;
        }

        const key = scopeKey(getRuntimeKey(), directory);
        const cached = get().snippetsByDirectory[key];
        if (!explicit && listedKey !== key) {
          set({ snippets: cached ?? [] });
          listedKey = key;
        }
        if (cached && cached.length > 0 && isKeyCurrent(key)) {
          if (!explicit) set({ snippets: cached, isLoading: false });
          return true;
        }

        const generation = registryGeneration;
        const defaultLoadId = explicit ? null : (latestDefaultLoadId += 1);
        const settleLoading = () => {
          if (defaultLoadId === latestDefaultLoadId) set({ isLoading: false });
        };
        if (!explicit) set({ isLoading: true });
        try {
          const snippets = await fetchList(key, directory, runtimeActive);
          if (!runtimeActive()) {
            settleLoading();
            return false;
          }
          if (generation !== registryGeneration) return get().loadSnippets(directoryOverride);

          loadedAtByKey.set(key, Date.now());
          const listed = isDefaultDirectory(directory);
          set((state) => ({
            snippetsByDirectory: { ...state.snippetsByDirectory, [key]: snippets },
            ...(listed && { snippets }),
          }));
          if (listed) listedKey = key;
          settleLoading();
          return explicit || listed;
        } catch (error) {
          if (runtimeActive() && generation !== registryGeneration) return get().loadSnippets(directoryOverride);
          settleLoading();
          if (runtimeActive()) console.error('[SnippetsStore] Failed to load:', error);
          return false;
        }
      },

      createSnippet: async (name, content, options = {}) => {
        const runtimeActive = captureRuntimeInstance();
        try {
          const explicit = options.directory !== undefined;
          const directory = explicit ? normalizeDirectoryInput(options.directory) : directoryOf();
          if (options.scope === 'project' && hasCheckout && !hasCheckout()) return { ok: false, reason: 'failed' };
          const queryParams = directory ? `?directory=${encodeURIComponent(directory)}` : '';
          const response = await runtimeFetch(`/api/config/snippets/${encodeURIComponent(name)}${queryParams}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ content, aliases: options.aliases, description: options.description, scope: options.scope }),
            isCurrentVisit: runtimeActive,
          });
          if (!runtimeActive()) return { ok: false, reason: 'stale' };
          if (!response.ok) {
            console.error('[SnippetsStore] Failed to create:', (await response.json().catch(() => null))?.error);
            return writeFailure(response.status);
          }
          invalidateRegistry();
          afterWrite?.();
          if (explicit || isDefaultDirectory(directory)) await get().loadSnippets(options.directory);
          return runtimeActive() ? { ok: true } : { ok: false, reason: 'stale' };
        } catch (error) {
          if (!runtimeActive()) return { ok: false, reason: 'stale' };
          console.error('[SnippetsStore] Failed to create:', error);
          return { ok: false, reason: 'failed' };
        }
      },

      updateSnippet: async (name, updates) => {
        const runtimeActive = captureRuntimeInstance();
        try {
          const directory = directoryOf();
          if ((updates.scope === 'project' || get().getSnippetByName(name)?.source === 'project') && hasCheckout && !hasCheckout()) return { ok: false, reason: 'failed' };
          const queryParams = directory ? `?directory=${encodeURIComponent(directory)}` : '';
          const response = await runtimeFetch(`/api/config/snippets/${encodeURIComponent(name)}${queryParams}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(updates),
            isCurrentVisit: runtimeActive,
          });
          if (!runtimeActive()) return { ok: false, reason: 'stale' };
          if (!response.ok) {
            console.error('[SnippetsStore] Failed to update:', (await response.json().catch(() => null))?.error);
            return writeFailure(response.status);
          }
          invalidateRegistry();
          afterWrite?.();
          const payload: { snippet?: Snippet } = await response.json().catch(() => ({}));
          if (!runtimeActive()) return { ok: false, reason: 'stale' };
          if (!isDefaultDirectory(directory)) return { ok: true };
          const saved = payload.snippet;
          if (saved) {
            const key = scopeKey(getRuntimeKey(), directory);
            const replace = (list: Snippet[]) => list.map((item) => (item.name === name ? saved : item));
            set((state) => ({
              snippets: replace(state.snippets),
              snippetsByDirectory: { ...state.snippetsByDirectory, [key]: replace(state.snippetsByDirectory[key] ?? []) },
              selectedSnippetName: state.selectedSnippetName === name ? saved.name : state.selectedSnippetName,
            }));
          }
          await get().loadSnippets();
          return runtimeActive() ? { ok: true } : { ok: false, reason: 'stale' };
        } catch (error) {
          if (!runtimeActive()) return { ok: false, reason: 'stale' };
          console.error('[SnippetsStore] Failed to update:', error);
          return { ok: false, reason: 'failed' };
        }
      },

      deleteSnippet: async (name) => {
        const runtimeActive = captureRuntimeInstance();
        try {
          const directory = directoryOf();
          if (get().getSnippetByName(name)?.source === 'project' && hasCheckout && !hasCheckout()) return 'failed';
          const queryParams = directory ? `?directory=${encodeURIComponent(directory)}` : '';
          const response = await runtimeFetch(`/api/config/snippets/${encodeURIComponent(name)}${queryParams}`, {
            method: 'DELETE',
            isCurrentVisit: runtimeActive,
          });
          if (!runtimeActive()) return 'stale';
          if (!response.ok) throw new Error((await response.json().catch(() => null))?.error || 'Failed to delete snippet');
          invalidateRegistry();
          afterWrite?.();
          if (!isDefaultDirectory(directory)) return 'deleted';
          if (get().selectedSnippetName === name) set({ selectedSnippetName: null });
          await get().loadSnippets();
          return runtimeActive() ? 'deleted' : 'stale';
        } catch (error) {
          if (!runtimeActive()) return 'stale';
          console.error('[SnippetsStore] Failed to delete:', error);
          return 'failed';
        }
      },

      expandText: async (text, directoryOverride) => {
        if (!HAS_SNIPPET_TOKEN.test(text)) return text;
        const directory = directoryOverride !== undefined ? normalizeDirectoryInput(directoryOverride) : directoryOf();
        const key = scopeKey(getRuntimeKey(), directory);
        const cached = get().snippetsByDirectory[key];
        if (cached && isKeyCurrent(key) && !namesKnownSnippet(text, cached)) return text;
        return (await expand(directory, { text }, captureRuntimeInstance())) ?? text;
      },

      previewSnippet: async (content) => (await expand(directoryOf(), { content }, captureRuntimeInstance())) ?? '',

      getSnippetByName: (name) => get().snippets.find((snippet) => snippet.name === name || snippet.aliases.includes(name)),
    }),
    { name: 'snippets-store' },
  ),
);
}

let settingsStore: { key: string; store: typeof useSnippetsStore; active: () => boolean } | null = null;

export const useSnippetsStore = createSnippetsStore(getRequestDirectory, () => {
  settingsStore?.store.getState().invalidateRegistry();
});

export function getSettingsSnippetsStore() {
  if (isVSCodeRuntime()) return useSnippetsStore;
  const directory = settingsTarget('library').routeDirectory;
  const key = JSON.stringify([getRuntimeKey(), directory]);
  if (settingsStore?.key === key && settingsStore.active()) return settingsStore.store;
  const active = captureRuntimeInstance();
  const store = createSnippetsStore(captureSettingsDirectory('library', directory, active), () => {
    useSnippetsStore.getState().invalidateRegistry();
  }, () => settingsTarget('library').directory !== null);
  settingsStore = { key, store, active };
  return store;
}

export function useSettingsSnippetsStore() {
  useSettingsTarget('library');
  return getSettingsSnippetsStore();
}
