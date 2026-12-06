import { create } from 'zustand';
import {
  clearCustomEndpoint,
  clearGeminiKey,
  clearRoutingToken,
  fetchRoutingState,
  ROUTING_UNAVAILABLE,
  saveClassifierSource,
  saveCustomEndpoint,
  saveGeminiKey,
  saveRoutingConfig,
  saveRoutingToken,
  type ClassifierSource,
  type CustomEndpointInput,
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
  clearGeminiKey: () => Promise<void>;
  setClassifierSource: (source: ClassifierSource) => Promise<void>;
  setCustomEndpoint: (endpoint: CustomEndpointInput) => Promise<void>;
  clearCustomEndpoint: () => Promise<void>;
}

let loadGeneration = 0;

export const useRoutingStore = create<RoutingStoreState>()((set, get) => ({
  ...ROUTING_UNAVAILABLE,
  loaded: false,
  loadError: null,
  decisions: {},

  load: async () => {
    const generation = ++loadGeneration;
    try {
      const state = await fetchRoutingState();
      if (generation !== loadGeneration) return;
      set({ ...state, loaded: true, loadError: null });
    } catch (error) {
      if (generation !== loadGeneration) return;
      set({ loaded: true, loadError: error instanceof Error ? error.message : String(error) });
    }
  },

  resetForRuntime: () => {
    loadGeneration += 1;
    set({ ...ROUTING_UNAVAILABLE, loaded: false, loadError: null, decisions: {} });
  },

  applyState: (state) => {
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
    const generation = loadGeneration;
    const state = await saveRoutingConfig(config);
    if (generation === loadGeneration) get().applyState(state);
  },

  setToken: async (token) => {
    const generation = loadGeneration;
    const state = await saveRoutingToken(token);
    if (generation === loadGeneration) get().applyState(state);
  },

  clearToken: async () => {
    const generation = loadGeneration;
    const state = await clearRoutingToken();
    if (generation === loadGeneration) get().applyState(state);
  },

  setGeminiKey: async (key) => {
    const generation = loadGeneration;
    const state = await saveGeminiKey(key);
    if (generation === loadGeneration) get().applyState(state);
  },

  clearGeminiKey: async () => {
    const generation = loadGeneration;
    const state = await clearGeminiKey();
    if (generation === loadGeneration) get().applyState(state);
  },

  setClassifierSource: async (source) => {
    const generation = loadGeneration;
    const state = await saveClassifierSource(source);
    if (generation === loadGeneration) get().applyState(state);
  },

  setCustomEndpoint: async (endpoint) => {
    const generation = loadGeneration;
    const state = await saveCustomEndpoint(endpoint);
    if (generation === loadGeneration) get().applyState(state);
  },

  clearCustomEndpoint: async () => {
    const generation = loadGeneration;
    const state = await clearCustomEndpoint();
    if (generation === loadGeneration) get().applyState(state);
  },
}));

export const selectAutoReady = (state: RoutingStoreState): boolean => state.available && state.autoReady;

export const selectSafetyNetAvailable = (state: RoutingStoreState): boolean => state.available && state.jevAvailable;
