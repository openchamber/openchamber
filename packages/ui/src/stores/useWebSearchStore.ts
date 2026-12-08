
import { create } from 'zustand';
import { z } from 'zod';
import { opencodeClient } from '@/lib/opencode/client';
import {
  listWebSearchProviders,
  readWebSearchAccounts,
  loadWebSearchSelection,
  removeWebSearchKey,
  saveWebSearchCredential,
  webSearchSelectionToConfig,
  type WebSearchConnectAnswer,
  type WebSearchProvider,
  type WebSearchProviderAccess,
  type WebSearchSelection,
} from '@/lib/opencode/websearch';
import { reportSettingsSaveState } from '@/lib/persistence';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { isVSCodeRuntime } from '@/lib/desktop';
import { settingsTarget } from '@/lib/settings/machine-target';
import { nodeIdOfLocation } from '@/lib/locations/location';

export type WebSearchSnapshot = {
  scope: string;
  directory: string | null;
  providers: WebSearchProvider[];
  selection: WebSearchSelection;
  access: Record<string, WebSearchProviderAccess> | null;
  connectable: WebSearchProvider[];
  projectOverride: string | null;
};

type WebSearchState =
  | { kind: 'idle' }
  | { kind: 'loading'; scope: string }
  | { kind: 'ready'; snapshot: WebSearchSnapshot }
  | { kind: 'failed'; scope: string; needsUpdate: boolean };

type WebSearchStore = {
  state: WebSearchState;
  load: () => Promise<void>;
  setSelection: (selection: WebSearchSelection) => Promise<boolean>;
  saveKey: (providerId: string, input: { key: string; answer: WebSearchConnectAnswer }) => Promise<boolean>;
  removeKey: (providerId: string) => Promise<boolean>;
};

const currentDirectory = (): string | null => isVSCodeRuntime() ? opencodeClient.getDirectory() ?? null : settingsTarget('opencode').routeDirectory;

export const getWebSearchScopeKey = (): string => JSON.stringify([getRuntimeKey(), currentDirectory(), isVSCodeRuntime() || settingsTarget('opencode').available]);

let readGeneration = 0;
let selectionRevision = 0;
let selectionWritesInFlight = 0;

const errorBodySchema = z.object({ error: z.string() });
const sourceBodySchema = z.object({ projectPath: z.string().min(1).nullable() });
class MachineUpdateRequired extends Error {}
const remoteChoiceSchema = sourceBodySchema.extend({ selection: z.union([z.literal(false), z.string().min(1), z.null()]) });

const readChoice = async (directory: string | null) => {
  const remote = nodeIdOfLocation(directory) !== null;
  const machineOnly = !isVSCodeRuntime() && settingsTarget('opencode').directory === null;
  const response = await runtimeFetch('/api/config/websearch', {
    query: { directory: directory || undefined, scope: machineOnly ? 'machine' : undefined, view: remote ? 'selection' : undefined },
  });
  if (!response.ok) throw new Error(`Web search settings returned HTTP ${response.status}`);
  const body = await response.json();
  if (!remote && !machineOnly) return { projectOverride: sourceBodySchema.parse(body).projectPath, selection: await loadWebSearchSelection(directory) };
  if (sourceBodySchema.safeParse(body).success && !Object.hasOwn(body, 'selection')) throw new MachineUpdateRequired();
  const { selection, projectPath } = remoteChoiceSchema.parse(body);
  const choice: WebSearchSelection = selection === null ? { kind: 'default' } : selection === false ? { kind: 'off' }
    : selection === 'random' ? { kind: 'random' } : { kind: 'provider', id: selection };
  return { projectOverride: projectPath, selection: choice };
};

const readSelectionError = async (response: Response): Promise<string> => {
  const body = errorBodySchema.safeParse(await response.json().catch(() => null));
  return body.data?.error ?? `HTTP ${response.status}`;
};

export const useWebSearchStore = create<WebSearchStore>()((set, get) => ({
  state: { kind: 'idle' },

  load: async () => {
    const scope = getWebSearchScopeKey();
    const directory = currentDirectory();
    const generation = ++readGeneration;
    const revisionAtStart = selectionRevision;
    const previous = get().state;
    const hasSnapshot = previous.kind === 'ready' && previous.snapshot.scope === scope;
    if (!hasSnapshot) set({ state: { kind: 'loading', scope } });

    try {
      const [providers, choice] = await Promise.all([
        listWebSearchProviders(directory),
        readChoice(directory),
      ]);
      const accounts = await readWebSearchAccounts(directory, providers.map((provider) => provider.id)).catch(() => null);
      if (generation !== readGeneration || getWebSearchScopeKey() !== scope) return;
      const current = get().state;
      const localChoiceIsNewer = selectionRevision !== revisionAtStart || selectionWritesInFlight > 0;
      const selection = localChoiceIsNewer && current.kind === 'ready' && current.snapshot.scope === scope
        ? current.snapshot.selection
        : choice.selection;
      set({
        state: {
          kind: 'ready',
          snapshot: {
             scope,
            directory,
            providers,
            selection,
            access: accounts?.access ?? null,
            connectable: accounts?.connectable ?? [],
            projectOverride: choice.projectOverride,
          },
        },
      });
    } catch (error) {
      if (generation !== readGeneration || getWebSearchScopeKey() !== scope) return;
      console.warn('[web-search] failed to read providers', error);
      const current = get().state;
      if (current.kind === 'ready' && current.snapshot.scope === scope) return;
      set({ state: { kind: 'failed', scope, needsUpdate: error instanceof MachineUpdateRequired } });
    }
  },

  setSelection: async (selection) => {
    const current = get().state;
    if (current.kind !== 'ready' || current.snapshot.scope !== getWebSearchScopeKey() || current.snapshot.projectOverride) return false;
    const previous = current.snapshot.selection;
    selectionRevision += 1;
    const revision = selectionRevision;
    set({ state: { kind: 'ready', snapshot: { ...current.snapshot, selection } } });
    reportSettingsSaveState('saving');

    let failed = false;
    selectionWritesInFlight += 1;
    try {
      const response = await runtimeFetch('/api/config/websearch', {
         method: 'PUT',
        query: {
          directory: current.snapshot.directory || undefined,
          scope: !isVSCodeRuntime() && settingsTarget('opencode').directory === null ? 'machine' : undefined,
        },
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ selection: webSearchSelectionToConfig(selection) }),
      });
      if (!response.ok) {
        console.warn('[web-search] failed to save the choice', await readSelectionError(response));
        failed = true;
      }
    } catch (error) {
      console.warn('[web-search] failed to save the choice', error);
      failed = true;
    } finally {
      selectionWritesInFlight -= 1;
    }

    if (!failed) {
      reportSettingsSaveState('saved');
      opencodeClient.clearConfigCache();
      return true;
    }
    reportSettingsSaveState('error');
    const latest = get().state;
    if (revision === selectionRevision && latest.kind === 'ready' && latest.snapshot.scope === current.snapshot.scope) {
      set({ state: { kind: 'ready', snapshot: { ...latest.snapshot, selection: previous } } });
    }
    return false;
  },

  saveKey: async (providerId, input) => {
    const current = get().state;
    if (current.kind !== 'ready' || current.snapshot.scope !== getWebSearchScopeKey()) return false;
    const connect = current.snapshot.access?.[providerId]?.connect;
    if (!connect) return false;
    try {
      await saveWebSearchCredential(current.snapshot.directory, providerId, connect, input);
    } catch (error) {
      console.warn('[web-search] failed to save the key', error);
      return false;
    }
    void get().load();
    return true;
  },

  removeKey: async (providerId) => {
    const current = get().state;
    if (current.kind !== 'ready' || current.snapshot.scope !== getWebSearchScopeKey()) return false;
    const status = current.snapshot.access?.[providerId]?.key;
    if (status?.kind !== 'stored') return false;
    try {
      await removeWebSearchKey(current.snapshot.directory, status.ids);
    } catch (error) {
      console.warn('[web-search] failed to remove the key', error);
      void get().load();
      return false;
    }
    void get().load();
    return true;
  },
}));

export const refreshWebSearchIfLoaded = async (): Promise<void> => {
  if (useWebSearchStore.getState().state.kind === 'idle') return;
  await useWebSearchStore.getState().load();
};
