import { create } from 'zustand';
import { z } from 'zod';

import { isVSCodeRuntime } from '@/lib/desktop';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { isSpaceDirectory } from '@/lib/spaces/space-route';

const statusSchema = z.object({
  delivery: z.enum(['file', 'restart', 'none', 'remote']),
  inGlobalConfig: z.boolean(),
  bridgeActive: z.boolean(),
  loadedInDirectory: z.boolean().nullable().optional(),
});

type PluginStatus = z.infer<typeof statusSchema>;

const STALE_AFTER_MS = 30_000;

export type PermissionModesLock = 'pluginMissing' | 'remoteOpenCode';

export const permissionModesLockOf = ({ delivery, inGlobalConfig, bridgeActive, loadedInDirectory }: PluginStatus): PermissionModesLock | null => {
  if (delivery === 'file' || delivery === 'restart') return null;
  if (delivery === 'remote') return 'remoteOpenCode';
  const loaded = loadedInDirectory === true || loadedInDirectory === false ? loadedInDirectory : inGlobalConfig && bridgeActive;
  return loaded ? null : 'pluginMissing';
};

const LOCK_LABEL_KEYS = {
  pluginMissing: 'chat.chatInput.permissionMode.pluginMissing',
  remoteOpenCode: 'chat.chatInput.permissionMode.remoteOpenCode',
} as const satisfies Record<PermissionModesLock, string>;

export const permissionModesLockLabelKey = (lock: PermissionModesLock) => LOCK_LABEL_KEYS[lock];

interface PermissionHookState {
  present: Record<string, { lock: PermissionModesLock | null; at: number; runtimeKey: string }>;
  refresh: (directory: string, options?: { force?: boolean }) => Promise<void>;
}

const keyOf = (directory: string) => `${getRuntimeKey()}\n${directory}`;
const inFlight = new Map<string, Promise<void>>();

export const usePermissionHookStore = create<PermissionHookState>()((set, get) => ({
  present: {},
  refresh: async (directory, { force = false } = {}) => {
    if (isVSCodeRuntime() || isSpaceDirectory(directory)) return;
    const key = keyOf(directory);
    const known = get().present[key];
    if (!force && known && Date.now() - known.at < STALE_AFTER_MS) return;
    const running = inFlight.get(key);
    if (running) return running;
    const runtimeKey = getRuntimeKey();
    const task = (async () => {
      try {
        const response = await runtimeFetch('/api/config/external-opencode-plugin', {
          headers: { Accept: 'application/json' },
          query: directory ? { directory } : undefined,
        });
        if (!response.ok || runtimeKey !== getRuntimeKey()) return;
        const parsed = statusSchema.safeParse(await response.json().catch(() => null));
        if (!parsed.success) return;
        set((state) => ({ present: { ...state.present, [key]: { lock: permissionModesLockOf(parsed.data), at: Date.now(), runtimeKey } } }));
      } catch {
        return;
      } finally {
        inFlight.delete(key);
      }
    })();
    inFlight.set(key, task);
    return task;
  },
}));

export const selectPermissionModesLock = (directory: string | null) => (state: PermissionHookState): PermissionModesLock | null => {
  if (isVSCodeRuntime() || directory === null || isSpaceDirectory(directory)) return null;
  return state.present[keyOf(directory)]?.lock ?? null;
};
