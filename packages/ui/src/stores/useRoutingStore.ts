import { create } from 'zustand';
import { captureRuntimeInstance } from '@/lib/runtime-switch';
import {
  clearCustomEndpoint,
  clearGeminiKey,
  clearRoutingToken,
  fetchRoutingState,
  ROUTING_UNAVAILABLE,
  saveClassifierSource,
  saveCustomEndpoint,
  saveGeminiKey,
  saveGeminiModel,
  saveRoutingConfig,
  saveRoutingToken,
  type ClassifierSource,
  type CustomEndpointInput,
  type GeminiDecisionModel,
  type RoutingConfig,
  type RoutingJevSource,
  type RoutingState,
} from '@/lib/routing/routingApi';

interface RoutingDecision {
  sessionId: string;
  at: number;
  category: string | null;
  confidence: number;
  reason: 'routed' | 'low-confidence' | 'unknown-category' | 'error' | 'not-ready';
  providerID?: string;
  modelID?: string;
  variant?: string | null;
  agent?: string | null;
  error?: string;
}

interface RoutingStoreState extends RoutingState {
  loaded: boolean;
  loadError: string | null;
  decisions: Record<string, RoutingDecision>;
  load: () => Promise<void>;
  resetForRuntime: () => void;
  applyState: (state: RoutingState) => void;
  applyAvailability: (state: { available: boolean; autoReady: boolean; jevAvailable: boolean; tokenPresent: boolean; jevSource: RoutingJevSource }) => void;
  recordDecision: (decision: RoutingDecision) => void;
  saveConfig: (config: RoutingConfig) => Promise<void>;
  setToken: (token: string) => Promise<void>;
  clearToken: () => Promise<void>;
  setGeminiKey: (key: string) => Promise<void>;
  setGeminiModel: (model: GeminiDecisionModel) => Promise<void>;
  clearGeminiKey: () => Promise<void>;
  setClassifierSource: (source: ClassifierSource) => Promise<void>;
  setCustomEndpoint: (endpoint: CustomEndpointInput) => Promise<void>;
  clearCustomEndpoint: () => Promise<void>;
}

export function createRoutingStore(directory?: string) {
  let loadGeneration = 0;
  let runtimeGeneration = 0;
  let writeQueue = Promise.resolve();
  return create<RoutingStoreState>()((set, get) => {
  const mutate = (request: () => Promise<RoutingState>) => {
    const runtime = runtimeGeneration;
    const runtimeActive = captureRuntimeInstance();
    const write = writeQueue.then(async () => {
      if (runtime !== runtimeGeneration || !runtimeActive()) throw new Error('The selected server changed.');
      const state = await request();
      if (runtime === runtimeGeneration && runtimeActive()) get().applyState(state);
    });
    writeQueue = write.catch(() => {});
    return write;
  };
  return ({
  ...ROUTING_UNAVAILABLE,
  loaded: false,
  loadError: null,
  decisions: {},

  load: async () => {
    const generation = ++loadGeneration;
    try {
      const state = await fetchRoutingState(directory);
      if (generation !== loadGeneration) return;
      set({ ...state, loaded: true, loadError: null });
    } catch (error) {
      if (generation !== loadGeneration) return;
      set({ loaded: true, loadError: error instanceof Error ? error.message : String(error) });
    }
  },

  resetForRuntime: () => {
    runtimeGeneration += 1;
    writeQueue = Promise.resolve();
    loadGeneration += 1;
    set({ ...ROUTING_UNAVAILABLE, loaded: false, loadError: null, decisions: {} });
  },

  applyState: (state) => {
    loadGeneration += 1;
    set({ ...state, loaded: true, loadError: null });
  },

  applyAvailability: ({ available, autoReady, jevAvailable, tokenPresent, jevSource }) => {
    set({ available, autoReady, jevAvailable, tokenPresent, jevSource });
    if (available) void get().load();
  },

  recordDecision: (decision) => {
    set((state) => ({ decisions: { ...state.decisions, [decision.sessionId]: decision } }));
  },

  saveConfig: async (config) => {
    if (directory) throw new Error('Routing configuration belongs to the connected server');
    await mutate(() => saveRoutingConfig(config));
  },

  setToken: (token) => mutate(() => saveRoutingToken(token, directory)),
  clearToken: () => mutate(() => clearRoutingToken(directory)),
  setGeminiKey: (key) => mutate(() => saveGeminiKey(key, directory)),
  setGeminiModel: (model) => mutate(() => saveGeminiModel(model, directory)),
  clearGeminiKey: () => mutate(() => clearGeminiKey(directory)),
  setClassifierSource: (source) => mutate(() => saveClassifierSource(source, directory)),
  setCustomEndpoint: (endpoint) => mutate(() => saveCustomEndpoint(endpoint, directory)),
  clearCustomEndpoint: () => mutate(() => clearCustomEndpoint(directory)),
  });
  });
}

export const useRoutingStore = createRoutingStore();

const machineStores = new Map<string, typeof useRoutingStore>();
let currentRuntime = captureRuntimeInstance();

export function routingStoreForMachine(nodeId: string) {
  if (!currentRuntime()) {
    machineStores.clear();
    currentRuntime = captureRuntimeInstance();
  }
  const existing = machineStores.get(nodeId);
  if (existing) return existing;
  const store = createRoutingStore(`/nodes/${nodeId}@settings`);
  machineStores.set(nodeId, store);
  return store;
}

export const selectAutoReady = (state: RoutingStoreState): boolean => state.available && state.autoReady;

export const selectSafetyNetAvailable = (state: RoutingStoreState): boolean => state.available && state.jevAvailable;
