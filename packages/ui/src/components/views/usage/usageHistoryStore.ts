import { create } from 'zustand';
import { z } from 'zod';

import { runtimeFetch } from '@/lib/runtime-fetch';
import { getRuntimeKey, subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';

const count = z.number().finite().nonnegative();

const tokensSchema = z.object({ input: count, output: count, reasoning: count, cacheRead: count, cacheWrite: count });

const modelSchema = z.object({
  providerID: z.string(),
  modelID: z.string(),
  variant: z.string().nullable(),
  steps: count,
  tokens: tokensSchema,
  cost: count,
});

const daySchema = z.object({
  date: z.string(),
  project: z.string(),
  sessions: count,
  subagents: count,
  prompts: count,
  steps: count,
  models: z.array(modelSchema),
  unattributed: z.object({ tokens: tokensSchema, cost: count }),
});

const statusSchema = z.object({
  syncedAt: z.number().nullable(),
  syncing: z.boolean(),
  error: z.string().nullable(),
});

const historySchema = statusSchema.extend({
  timeZone: z.string(),
  projects: z.array(z.object({ key: z.string(), path: z.string(), name: z.string().nullable(), opencodeProjectIDs: z.array(z.string()) })),
  days: z.array(daySchema),
});

export type UsageHistory = z.infer<typeof historySchema>;
export type UsageHistoryDay = z.infer<typeof daySchema>;
export type UsageHistoryModel = z.infer<typeof modelSchema>;

export type UsageHistoryEntry = {
  history: UsageHistory | null;
  loading: boolean;
  syncing: boolean;
  error: string | null;
};

const EMPTY_ENTRY: UsageHistoryEntry = { history: null, loading: false, syncing: false, error: null };

type UsageHistoryStore = {
  runtimeKey: string | null;
  entry: UsageHistoryEntry;
  refresh: () => Promise<void>;
  reset: () => void;
};

const errorText = async (response: Response): Promise<string> => {
  const body: unknown = await response.json().catch(() => null);
  const parsed = z.object({ error: z.string() }).safeParse(body);
  return parsed.success ? parsed.data.error : `HTTP ${response.status}`;
};

const readHistory = async (): Promise<UsageHistory> => {
  const response = await runtimeFetch('/api/usage-history', { headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error(await errorText(response));
  return historySchema.parse(await response.json());
};

const syncHistory = async (): Promise<string | null> => {
  const response = await runtimeFetch('/api/usage-history/sync', { method: 'POST', headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error(await errorText(response));
  return statusSchema.parse(await response.json()).error;
};

const messageOf = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));

let running: Promise<void> | null = null;
let generation = 0;

export const useUsageHistoryStore = create<UsageHistoryStore>()((set, get) => {
  const run = async () => {
    const runtimeKey = getRuntimeKey();
    const runGeneration = generation;
    const current = () => generation === runGeneration && get().runtimeKey === runtimeKey && getRuntimeKey() === runtimeKey;
    const update = (patch: Partial<UsageHistoryEntry>) => {
      if (current()) set({ entry: { ...get().entry, ...patch } });
    };
    if (get().runtimeKey !== runtimeKey) set({ runtimeKey, entry: EMPTY_ENTRY });
    update({ loading: true, syncing: true });
    try {
      update({ history: await readHistory(), loading: false });
    } catch (error) {
      update({ loading: false, syncing: false, error: messageOf(error) });
      return;
    }
    let syncError: string | null = null;
    try {
      if (!current()) return;
      syncError = await syncHistory();
    } catch (error) {
      syncError = messageOf(error);
    }
    try {
      if (!current()) return;
      update({ history: await readHistory(), syncing: false, error: syncError });
    } catch (error) {
      update({ syncing: false, error: syncError ?? messageOf(error) });
    }
  };

  return {
    runtimeKey: null,
    entry: EMPTY_ENTRY,
    refresh: () => {
      if (running) return running;
      const current = run().finally(() => {
        if (running === current) running = null;
      });
      running = current;
      return current;
    },
    reset: () => {
      generation += 1;
      running = null;
      set({ runtimeKey: null, entry: EMPTY_ENTRY });
    },
  };
});

subscribeRuntimeEndpointChanged(() => useUsageHistoryStore.getState().reset());
