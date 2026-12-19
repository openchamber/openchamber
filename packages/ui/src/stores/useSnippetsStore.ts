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
import { isSameUpstream, locationOf } from '@/lib/locations/location';
import { machineProjectOfSession, useNodesStore } from '@/lib/locations/nodes-store';
import { normalizeProjectPath, resolveProjectForSessionDirectory } from '@/lib/projectResolution';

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
  scope?: SnippetScope;
  directory?: string | null;
  onSaved?: (name: string) => void;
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
  quickCreateId: number;
  quickCreateSaving: boolean;

  setSelectedSnippet: (name: string | null) => void;
  setSnippetDraft: (draft: SnippetDraft | null) => void;
  setHasUnsavedChanges: (value: boolean) => void;
  openQuickCreate: (request: SnippetQuickCreate) => void;
  updateQuickCreateDraft: (updates: Pick<SnippetQuickCreate, 'name' | 'content' | 'scope'>) => void;
  setQuickCreateSaving: (saving: boolean, expectedId?: number) => void;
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
const NO_SESSION_EVIDENCE = [] as const;
const writeFailure = (status: number): SnippetWriteResult => ({ ok: false, reason: status === 409 ? 'taken' : 'failed' });

const SNIPPETS_LOAD_CACHE_TTL_MS = 5000;

const SNIPPET_NAME_PATTERN = /^[a-z0-9][a-z0-9_-]{0,79}$/i;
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

const resolveProjectRootForDirectory = (directory: string | null | undefined): string | null => {
  const trimmed = normalizeDirectoryInput(directory);
  if (!trimmed) return null;
  const location = locationOf(trimmed);
  if (location.kind === 'space') return null;
  const normalizedInput = normalizeProjectPath(trimmed);
  const differentRoot = (candidate: string | null | undefined): string | null => {
    const clean = candidate?.trim();
    if (!clean || !isSameUpstream(trimmed, clean)) return null;
    if (normalizeProjectPath(clean) === normalizedInput) return null;
    return clean;
  };
  if (location.kind === 'node') {
    const node = useNodesStore.getState().nodes.get(location.nodeId) ?? null;
    const machineProject = machineProjectOfSession(node, { directory: trimmed }, NO_SESSION_EVIDENCE)?.directory ?? null;
    return differentRoot(machineProject);
  }
  try {
    const sessionUI = useSessionUIStore.getState();
    const localProjects = useProjectsStore.getState().projects.filter((project) => locationOf(project.path).kind === 'local');
    const project = resolveProjectForSessionDirectory(localProjects, sessionUI.availableWorktreesByProject, trimmed, null);
    const resolved = differentRoot(project?.path);
    if (resolved) return resolved;
    if (normalizedInput) {
      for (const metadata of sessionUI.worktreeMetadata.values()) {
        if (normalizeProjectPath(metadata.path) === normalizedInput) {
          const fallback = differentRoot(metadata.projectDirectory);
          if (fallback) return fallback;
        }
      }
    }
  } catch (error) {
    console.warn('[SnippetsStore] Error resolving project snippet directory:', error);
  }
  return null;
};

const MAX_EXPANSION_COUNT = 15;

interface SnippetBlocks {
  prepend: string[];
  append: string[];
}

const parseSnippetBlocks = (content: string): SnippetBlocks & { inline: string } => {
  const blocks: SnippetBlocks = { prepend: [], append: [] };
  let inline = content;
  for (const type of ['prepend', 'append'] as const) {
    const regex = new RegExp(`<${type}>([\\s\\S]*?)(?:<\\/${type}>|$)`, 'gi');
    inline = inline.replace(regex, (_match: string, value: string) => {
      const normalized = String(value).trim();
      if (normalized) blocks[type].push(normalized);
      return '';
    });
  }
  inline = inline.replace(/<inject>[\s\S]*?(?:<\/inject>|$)/gi, '').trim();
  return { inline, prepend: blocks.prepend, append: blocks.append };
};

const buildSnippetRegistry = (snippets: readonly Snippet[]): Map<string, Snippet> => {
  const registry = new Map<string, Snippet>();
  const canonicalNames = new Set<string>();
  for (const snippet of snippets) {
    const key = snippet.name.toLowerCase();
    registry.set(key, snippet);
    canonicalNames.add(key);
    for (const alias of snippet.aliases ?? []) {
      const aliasKey = alias.toLowerCase();
      if (SNIPPET_NAME_PATTERN.test(alias) && !canonicalNames.has(aliasKey) && !registry.has(aliasKey)) {
        registry.set(aliasKey, snippet);
      }
    }
  }
  return registry;
};

const expandTextWithRegistry = (
  text: string,
  registry: Map<string, Snippet>,
  expansionCounts: Map<string, number>,
  collector: SnippetBlocks,
): string => {
  let expanded = text;
  let changed = true;
  while (changed) {
    const previous = expanded;
    let loopDetected = false;
    SNIPPET_TOKEN.lastIndex = 0;
    expanded = expanded.replace(SNIPPET_TOKEN, (match: string, name: string, offset: number, input: string) => {
      if (name.toLowerCase() === 'skill' && input[offset + match.length] === '(') return match;
      const snippet = registry.get(name.toLowerCase());
      if (!snippet) return match;
      const key = snippet.name.toLowerCase();
      const count = (expansionCounts.get(key) || 0) + 1;
      if (count > MAX_EXPANSION_COUNT) {
        loopDetected = true;
        return match;
      }
      expansionCounts.set(key, count);
      const parsed = parseSnippetBlocks(snippet.content);
      for (const block of parsed.prepend) collector.prepend.push(expandTextWithRegistry(block, registry, expansionCounts, collector));
      for (const block of parsed.append) collector.append.push(expandTextWithRegistry(block, registry, expansionCounts, collector));
      return expandTextWithRegistry(parsed.inline, registry, expansionCounts, collector);
    });
    changed = expanded !== previous && !loopDetected;
  }
  return expanded;
};

const expandSnippetsLocally = (text: string, snippets: readonly Snippet[]): string => {
  const registry = buildSnippetRegistry(snippets);
  const collector: SnippetBlocks = { prepend: [], append: [] };
  const expanded = expandTextWithRegistry(text, registry, new Map(), collector).trim();
  return [...collector.prepend, expanded, ...collector.append].filter(Boolean).join('\n\n');
};

const previewSnippetLocally = (content: string, snippets: readonly Snippet[]): string => {
  const registry = buildSnippetRegistry(snippets);
  const collector: SnippetBlocks = { prepend: [], append: [] };
  const counts = new Map<string, number>();
  const parsed = parseSnippetBlocks(content);
  for (const block of parsed.prepend) collector.prepend.push(expandTextWithRegistry(block, registry, counts, collector));
  for (const block of parsed.append) collector.append.push(expandTextWithRegistry(block, registry, counts, collector));
  const inline = expandTextWithRegistry(parsed.inline, registry, counts, collector).trim();
  return [...collector.prepend, inline, ...collector.append].filter(Boolean).join('\n\n');
};

const mergeSnippets = (
  primary: readonly Snippet[],
  fallback: readonly Snippet[],
  primaryDirectory: string | null,
  fallbackDirectory: string | null,
) => {
  const byName = new Map<string, Snippet>();
  const owners = new Map<string, string | null>();
  const ordered: Snippet[] = [];
  const addGroup = (items: readonly Snippet[], ownerDirectory: string | null) => {
    for (const snippet of items) {
      const key = snippet.name.toLowerCase();
      if (byName.has(key)) continue;
      byName.set(key, snippet);
      owners.set(key, ownerDirectory);
      ordered.push(snippet);
    }
  };
  addGroup(primary.filter((snippet) => snippet.source === 'project'), primaryDirectory);
  addGroup(fallback.filter((snippet) => snippet.source === 'project'), fallbackDirectory);
  addGroup(primary.filter((snippet) => snippet.source !== 'project'), primaryDirectory);
  addGroup(fallback.filter((snippet) => snippet.source !== 'project'), fallbackDirectory);
  const claimedTriggers = new Set(byName.keys());
  for (const snippet of ordered) {
    const key = snippet.name.toLowerCase();
    const aliases = snippet.aliases ?? [];
    const filteredAliases: string[] = [];
    for (const alias of aliases) {
      const aliasKey = alias.toLowerCase();
      if (!SNIPPET_NAME_PATTERN.test(alias) || claimedTriggers.has(aliasKey)) continue;
      claimedTriggers.add(aliasKey);
      filteredAliases.push(alias);
    }
    if (filteredAliases.length !== aliases.length) {
      byName.set(key, { ...snippet, aliases: filteredAliases });
    }
  }
  return {
    snippets: Array.from(byName.values()).sort((a, b) => a.name.localeCompare(b.name)),
    owners,
  };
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

function createSnippetsStore(
  directoryOf: () => string | null,
  afterWrite?: (directory: string | null) => void,
  hasCheckout?: () => boolean,
  options?: { resolveProjectRoot?: (directory: string | null) => string | null; onInvalidate?: () => void },
) {
  let registryGeneration = 0;
  let latestDefaultLoadId = 0;
  const loadedAtByKey = new Map<string, number>();
  const ownersByKey = new Map<string, Map<string, string | null>>();
  const inFlightByKey = new Map<string, { generation: number; promise: Promise<{ snippets: Snippet[]; owners: Map<string, string | null> } | null> }>();
  let listedDirectory: string | null | undefined;
  let listedRuntimeKey: string | undefined;

  const projectRootOf = (directory: string | null): string | null =>
    options?.resolveProjectRoot ? options.resolveProjectRoot(directory) : null;

  const tryDirectoryOf = (): { ok: true; directory: string | null } | { ok: false } => {
    try {
      return { ok: true, directory: directoryOf() };
    } catch {
      return { ok: false };
    }
  };

  const isKeyCurrent = (key: string): boolean => {
    const loadedAt = loadedAtByKey.get(key);
    return loadedAt !== undefined && Date.now() - loadedAt < SNIPPETS_LOAD_CACHE_TTL_MS;
  };

  const isOwnerCurrent = (runtimeActive: () => boolean, expectedDirectory: string | null, explicit: boolean): boolean => {
    if (!runtimeActive()) return false;
    if (explicit) return true;
    const current = tryDirectoryOf();
    return current.ok && current.directory === expectedDirectory;
  };

  const ownerDirectoryOfSnippet = (runtimeKey: string, directory: string | null, name: string): string | null => {
    const owners = ownersByKey.get(scopeKey(runtimeKey, directory));
    const lower = name.toLowerCase();
    if (owners?.has(lower)) return owners.get(lower) ?? directory;
    return directory;
  };

  const invalidateRegistry = () => {
    registryGeneration += 1;
    loadedAtByKey.clear();
    inFlightByKey.clear();
    options?.onInvalidate?.();
  };

  const fetchKeySnippets = (
    key: string,
    directory: string | null,
    runtimeActive: () => boolean,
    generation: number,
  ): Promise<{ snippets: Snippet[]; owners: Map<string, string | null> } | null> => {
    const existing = inFlightByKey.get(key);
    if (existing?.generation === generation) return existing.promise;

    const projectRoot = projectRootOf(directory);
    const request = (async (): Promise<{ snippets: Snippet[]; owners: Map<string, string | null> } | null> => {
      const primary = await fetchSnippetsList(directory, runtimeActive);
      if (!runtimeActive()) return null;
      if (!projectRoot) {
        const owners = new Map<string, string | null>();
        for (const snippet of primary) owners.set(snippet.name.toLowerCase(), directory);
        return { snippets: primary, owners };
      }
      const rootSnippets = await fetchSnippetsList(projectRoot, runtimeActive).catch(() => null);
      if (!runtimeActive()) return null;
      if (!rootSnippets) {
        const owners = new Map<string, string | null>();
        for (const snippet of primary) owners.set(snippet.name.toLowerCase(), directory);
        return { snippets: primary, owners };
      }
      return mergeSnippets(primary, rootSnippets, directory, projectRoot);
    })();

    const entry = { generation, promise: request };
    inFlightByKey.set(key, entry);
    void request.then(
      () => { if (inFlightByKey.get(key) === entry) inFlightByKey.delete(key); },
      () => { if (inFlightByKey.get(key) === entry) inFlightByKey.delete(key); },
    );
    return request;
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
      quickCreateId: 0,
      quickCreateSaving: false,
      invalidateRegistry,
      resetForRuntimeSwitch: () => {
        invalidateRegistry();
        ownersByKey.clear();
        latestDefaultLoadId += 1;
        listedDirectory = undefined;
        listedRuntimeKey = undefined;
        set({
          snippets: [],
          snippetsByDirectory: {},
          isLoading: false,
          selectedSnippetName: null,
          snippetDraft: null,
          hasUnsavedChanges: false,
          editorDraft: null,
          quickCreate: null,
          quickCreateSaving: false,
        });
      },

      setSelectedSnippet: (name) => set((state) => name === state.selectedSnippetName ? state : { selectedSnippetName: name, editorDraft: null }),
      setSnippetDraft: (draft) => set({ snippetDraft: draft }),
      setHasUnsavedChanges: (value) => set({ hasUnsavedChanges: value }),
      openQuickCreate: (request) => set((state) => ({ quickCreate: request, quickCreateId: state.quickCreateId + 1, quickCreateSaving: false })),
      updateQuickCreateDraft: (updates) => set((state) => state.quickCreate
        ? { quickCreate: { ...state.quickCreate, ...updates } }
        : state),
      setQuickCreateSaving: (saving, expectedId) => set((state) => (
        expectedId === undefined || state.quickCreateId === expectedId ? { quickCreateSaving: saving } : state
      )),
      closeQuickCreate: (expectedId) => set((state) => (
        expectedId === undefined || state.quickCreateId === expectedId ? { quickCreate: null, quickCreateSaving: false } : state
      )),

      loadSnippets: async (directoryOverride) => {
        const runtimeActive = captureRuntimeInstance();
        const runtimeKey = getRuntimeKey();
        const explicit = directoryOverride !== undefined;
        let directory: string | null;
        if (explicit) {
          directory = normalizeDirectoryInput(directoryOverride);
        } else {
          const resolved = tryDirectoryOf();
          if (!resolved.ok) {
            set({ isLoading: false });
            return false;
          }
          directory = resolved.directory;
        }

        const key = scopeKey(runtimeKey, directory);
        if (!explicit && (listedRuntimeKey !== runtimeKey || listedDirectory !== directory)) {
          set({ snippets: [] });
          listedDirectory = directory;
          listedRuntimeKey = runtimeKey;
        }

        const cached = get().snippetsByDirectory[key];
        if (cached && cached.length > 0 && isKeyCurrent(key)) {
          if (!explicit && (get().snippets !== cached || get().isLoading)) {
            set({ snippets: cached, isLoading: false });
          }
          return true;
        }

        const generation = registryGeneration;
        const defaultLoadId = explicit ? 0 : (latestDefaultLoadId += 1);
        const clearStaleDefaultLoading = () => {
          if (!explicit && defaultLoadId === latestDefaultLoadId && get().isLoading) {
            set({ isLoading: false });
          }
        };
        if (!explicit) set({ isLoading: true });
        try {
          const result = await fetchKeySnippets(key, directory, runtimeActive, generation);
          if (!runtimeActive() || result === null) {
            clearStaleDefaultLoading();
            return false;
          }
          if (generation !== registryGeneration) return get().loadSnippets(directoryOverride);

          const { snippets, owners } = result;
          loadedAtByKey.set(key, Date.now());
          ownersByKey.set(key, owners);
          const defaultTarget = tryDirectoryOf();
          const defaultMatches = defaultTarget.ok && defaultTarget.directory === directory;
          if (!explicit && !defaultMatches) {
            set((state) => {
              const snippetsByDirectory = { ...state.snippetsByDirectory, [key]: snippets };
              return defaultLoadId === latestDefaultLoadId ? { snippetsByDirectory, isLoading: false } : { snippetsByDirectory };
            });
            return false;
          }
          set((state) => {
            const snippetsByDirectory = { ...state.snippetsByDirectory, [key]: snippets };
            if (!explicit) return { snippetsByDirectory, snippets, isLoading: false };
            return defaultMatches ? { snippetsByDirectory, snippets } : { snippetsByDirectory };
          });
          if (!explicit || defaultMatches) {
            listedDirectory = directory;
            listedRuntimeKey = runtimeKey;
          }
          return true;
        } catch (error) {
          if (!runtimeActive()) {
            clearStaleDefaultLoading();
            return false;
          }
          if (!isOwnerCurrent(runtimeActive, directory, explicit)) {
            clearStaleDefaultLoading();
            return false;
          }
          if (generation !== registryGeneration) return get().loadSnippets(directoryOverride);
          console.error('[SnippetsStore] Failed to load:', error);
          if (!explicit) set({ isLoading: false });
          return false;
        }
      },

      createSnippet: async (name, content, writeOptions = {}) => {
        const runtimeActive = captureRuntimeInstance();
        const explicit = writeOptions.directory !== undefined;
        let directory: string | null = null;
        try {
          directory = explicit ? normalizeDirectoryInput(writeOptions.directory) : directoryOf();
          if (writeOptions.scope === 'project' && hasCheckout && !hasCheckout()) return { ok: false, reason: 'failed' };
          const writeDirectory = writeOptions.scope === 'project'
            ? projectRootOf(directory) ?? directory
            : directory;
          const queryParams = writeDirectory ? `?directory=${encodeURIComponent(writeDirectory)}` : '';
          const response = await runtimeFetch(`/api/config/snippets/${encodeURIComponent(name)}${queryParams}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ content, aliases: writeOptions.aliases, description: writeOptions.description, scope: writeOptions.scope }),
            isCurrentVisit: runtimeActive,
          });
          if (!isOwnerCurrent(runtimeActive, directory, explicit)) return { ok: false, reason: 'stale' };
          if (!response.ok) {
            const errorMessage = (await response.json().catch(() => null))?.error;
            if (!isOwnerCurrent(runtimeActive, directory, explicit)) return { ok: false, reason: 'stale' };
            console.error('[SnippetsStore] Failed to create:', errorMessage);
            return writeFailure(response.status);
          }
          invalidateRegistry();
          afterWrite?.(writeDirectory);
          await get().loadSnippets(writeOptions.directory);
          if (!isOwnerCurrent(runtimeActive, directory, explicit)) return { ok: false, reason: 'stale' };
          return { ok: true };
        } catch (error) {
          if (!isOwnerCurrent(runtimeActive, directory, explicit)) return { ok: false, reason: 'stale' };
          console.error('[SnippetsStore] Failed to create:', error);
          return { ok: false, reason: 'failed' };
        }
      },

      updateSnippet: async (name, updates) => {
        const runtimeActive = captureRuntimeInstance();
        const runtimeKey = getRuntimeKey();
        let directory: string | null = null;
        try {
          directory = directoryOf();
          const existing = get().getSnippetByName(name);
          if ((updates.scope === 'project' || existing?.source === 'project') && hasCheckout && !hasCheckout()) return { ok: false, reason: 'failed' };
          const targetDirectory = updates.scope === 'project' && existing?.source === 'global'
            ? projectRootOf(directory) ?? directory
            : ownerDirectoryOfSnippet(runtimeKey, directory, name);
          const queryParams = targetDirectory ? `?directory=${encodeURIComponent(targetDirectory)}` : '';
          const response = await runtimeFetch(`/api/config/snippets/${encodeURIComponent(name)}${queryParams}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(updates),
            isCurrentVisit: runtimeActive,
          });
          if (!isOwnerCurrent(runtimeActive, directory, false)) return { ok: false, reason: 'stale' };
          if (!response.ok) {
            const errorMessage = (await response.json().catch(() => null))?.error;
            if (!isOwnerCurrent(runtimeActive, directory, false)) return { ok: false, reason: 'stale' };
            console.error('[SnippetsStore] Failed to update:', errorMessage);
            return writeFailure(response.status);
          }
          const payload: { snippet?: Snippet } = await response.json().catch(() => ({}));
          if (!isOwnerCurrent(runtimeActive, directory, false)) return { ok: false, reason: 'stale' };
          const saved = payload.snippet;
          if (saved) {
            set((state) => ({
              snippets: state.snippets.map((item) => (item.name === name ? saved : item)),
              selectedSnippetName: state.selectedSnippetName === name ? saved.name : state.selectedSnippetName,
            }));
          }
          invalidateRegistry();
          afterWrite?.(targetDirectory);
          await get().loadSnippets();
          if (!isOwnerCurrent(runtimeActive, directory, false)) return { ok: false, reason: 'stale' };
          return { ok: true };
        } catch (error) {
          if (!isOwnerCurrent(runtimeActive, directory, false)) return { ok: false, reason: 'stale' };
          console.error('[SnippetsStore] Failed to update:', error);
          return { ok: false, reason: 'failed' };
        }
      },

      deleteSnippet: async (name) => {
        const runtimeActive = captureRuntimeInstance();
        const runtimeKey = getRuntimeKey();
        let directory: string | null = null;
        try {
          directory = directoryOf();
          if (get().getSnippetByName(name)?.source === 'project' && hasCheckout && !hasCheckout()) return 'failed';
          const targetDirectory = ownerDirectoryOfSnippet(runtimeKey, directory, name);
          const queryParams = targetDirectory ? `?directory=${encodeURIComponent(targetDirectory)}` : '';
          const response = await runtimeFetch(`/api/config/snippets/${encodeURIComponent(name)}${queryParams}`, {
            method: 'DELETE',
            isCurrentVisit: runtimeActive,
          });
          if (!isOwnerCurrent(runtimeActive, directory, false)) return 'stale';
          if (!response.ok) {
            const errorMessage = (await response.json().catch(() => null))?.error;
            if (!isOwnerCurrent(runtimeActive, directory, false)) return 'stale';
            throw new Error(errorMessage || 'Failed to delete snippet');
          }
          if (get().selectedSnippetName === name) set({ selectedSnippetName: null });
          invalidateRegistry();
          afterWrite?.(targetDirectory);
          await get().loadSnippets();
          if (!isOwnerCurrent(runtimeActive, directory, false)) return 'stale';
          return 'deleted';
        } catch (error) {
          if (!isOwnerCurrent(runtimeActive, directory, false)) return 'stale';
          console.error('[SnippetsStore] Failed to delete:', error);
          return 'failed';
        }
      },

      expandText: async (text, directoryOverride) => {
        if (!HAS_SNIPPET_TOKEN.test(text)) return text;
        const runtimeActive = captureRuntimeInstance();
        const runtimeKey = getRuntimeKey();
        const directory = directoryOverride !== undefined ? normalizeDirectoryInput(directoryOverride) : directoryOf();
        const key = scopeKey(runtimeKey, directory);
        const cached = get().snippetsByDirectory[key];
        if (cached && isKeyCurrent(key) && !namesKnownSnippet(text, cached)) return text;
        const projectRoot = projectRootOf(directory);
        if (projectRoot) {
          const merged = cached && isKeyCurrent(key)
            ? cached
            : await fetchKeySnippets(key, directory, runtimeActive, registryGeneration)
              .then((result) => {
                if (!result || !runtimeActive()) return null;
                loadedAtByKey.set(key, Date.now());
                ownersByKey.set(key, result.owners);
                set((state) => ({ snippetsByDirectory: { ...state.snippetsByDirectory, [key]: result.snippets } }));
                return result.snippets;
              })
              .catch(() => null);
          if (!runtimeActive()) return text;
          if (merged) return expandSnippetsLocally(text, merged);
        }
        return (await requestExpansion(directory, { text }, runtimeActive)) ?? text;
      },

      previewSnippet: async (content) => {
        const runtimeActive = captureRuntimeInstance();
        const runtimeKey = getRuntimeKey();
        const directory = directoryOf();
        const projectRoot = projectRootOf(directory);
        if (projectRoot) {
          const key = scopeKey(runtimeKey, directory);
          const cached = get().snippetsByDirectory[key];
          const merged = cached && isKeyCurrent(key)
            ? cached
            : await fetchKeySnippets(key, directory, runtimeActive, registryGeneration)
              .then((result) => {
                if (!result || !runtimeActive()) return null;
                loadedAtByKey.set(key, Date.now());
                ownersByKey.set(key, result.owners);
                set((state) => ({ snippetsByDirectory: { ...state.snippetsByDirectory, [key]: result.snippets } }));
                return result.snippets;
              })
              .catch(() => null);
          if (!runtimeActive()) return '';
          if (merged) return previewSnippetLocally(content, merged);
        }
        return (await requestExpansion(directory, { content }, runtimeActive)) ?? '';
      },

      getSnippetByName: (name) => get().snippets.find((snippet) => snippet.name === name || snippet.aliases.includes(name)),
    }),
    { name: 'snippets-store' },
  ),
);
}

let settingsStore: { key: string; store: typeof useSnippetsStore; active: () => boolean } | null = null;

export const useSnippetsStore = createSnippetsStore(
  getRequestDirectory,
  (writtenDirectory) => {
    if (settingsStore?.active() && isSameUpstream(settingsTarget('library').routeDirectory, writtenDirectory)) {
      settingsStore.store.getState().invalidateRegistry();
    }
  },
  undefined,
  {
    resolveProjectRoot: resolveProjectRootForDirectory,
    onInvalidate: () => {
      if (settingsStore?.active()) settingsStore.store.getState().invalidateRegistry();
    },
  },
);

export function getSettingsSnippetsStore() {
  if (isVSCodeRuntime()) return useSnippetsStore;
  const directory = settingsTarget('library').routeDirectory;
  const key = JSON.stringify([getRuntimeKey(), directory]);
  if (settingsStore?.key === key && settingsStore.active()) return settingsStore.store;
  const active = captureRuntimeInstance();
  const store = createSnippetsStore(captureSettingsDirectory('library', directory, active), () => {
    if (active()) useSnippetsStore.getState().invalidateRegistry();
  }, () => settingsTarget('library').directory !== null);
  settingsStore = { key, store, active };
  return store;
}

export function useSettingsSnippetsStore() {
  useSettingsTarget('library');
  return getSettingsSnippetsStore();
}