import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { z } from 'zod';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { useUIStore } from '@/stores/useUIStore';
import { reportSettingsSaveState } from '@/lib/persistence';
import { captureRuntimeInstance, getRuntimeKey, subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';

const refs = z.array(z.object({ providerID: z.string(), modelID: z.string() }));
const route = '/api/config/model-visibility';
type Snapshot = { key: string; models: z.infer<typeof refs> };
const listeners = new Set<(snapshot: Snapshot) => void>();
const channelName = 'openchamber:model-visibility';

export function useProviderModelVisibility(directory: string | null) {
  const machine = nodeIdOfLocation(directory);
  const remote = Boolean(machine);
  const runtime = useSyncExternalStore(subscribeRuntimeEndpointChanged, getRuntimeKey, getRuntimeKey);
  const key = JSON.stringify([runtime, machine]);
  const local = useUIStore((s) => s.hiddenModels);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const values = snapshot?.key === key ? snapshot.models : null;
  const [saveFailed, setSaveFailed] = useState(false);
  const generation = useRef(0);
  const pending = useRef(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    const revision = ++generation.current;
    setSnapshot(null);
    setSaveFailed(false);
    pending.current = false;
    setSaving(false);
    if (!remote) return;
    let sequence = 0;
    const receive = (next: Snapshot) => {
      if (next.key !== key) return;
      sequence++;
      setSnapshot(next);
    };
    listeners.add(receive);
    let invalidation: AbortController | undefined;
    const refresh = async (invalidate = false) => {
      const request = ++sequence;
      if (invalidate) {
        invalidation?.abort();
        invalidation = new AbortController();
      }
      try {
        const res = await runtimeFetch(route, { directory, signal: invalidation?.signal, cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const result = refs.parse(await res.json());
        if (request === sequence && generation.current === revision) setSnapshot({ key, models: result });
      } catch {
        // A failed refresh says nothing about which models the machine hides.
      }
    };
    const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(channelName);
    if (channel) channel.onmessage = (event) => { if (event.data === key) void refresh(true); };
    void refresh();
    return () => { generation.current++; invalidation?.abort(); listeners.delete(receive); channel?.close(); };
  }, [directory, remote, key]);

  async function set(providerID: string, modelIDs: string[], action: 'hide' | 'show' | 'replace') {
    if (!remote) {
      const store = useUIStore.getState();
      if (action === 'replace') store.hideAllModels(providerID, modelIDs);
      else store.toggleHiddenModel(providerID, modelIDs[0]);
      return;
    }
    if (!values || pending.current) return;
    const revision = generation.current;
    const currentRuntime = captureRuntimeInstance();
    setSaveFailed(false);
    pending.current = true;
    setSaving(true);
    reportSettingsSaveState('saving');
    try {
      const res = await runtimeFetch(route, { directory, method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ providerID, modelIDs, action }) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const result = refs.parse(await res.json());
      if (currentRuntime()) {
        for (const listener of listeners) listener({ key, models: result });
        if (typeof BroadcastChannel !== 'undefined') {
          const channel = new BroadcastChannel(channelName);
          channel.postMessage(key);
          channel.close();
        }
      }
      reportSettingsSaveState('saved');
    } catch {
      if (generation.current === revision) setSaveFailed(true);
      reportSettingsSaveState('error');
    }
    finally { if (generation.current === revision) { pending.current = false; setSaving(false); } }
  }
  return { hiddenModels: remote ? values ?? [] : local, ready: !remote || values !== null, saving, saveFailed, set };
}
