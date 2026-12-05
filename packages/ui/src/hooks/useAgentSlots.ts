import React from 'react';
import { readAgentSlots } from '@/lib/locations/nodes-api';
import { loadDesktopSettings, updateDesktopSettings } from '@/lib/persistence';

export function useAgentSlots() {
  const [slots, setSlots] = React.useState<number>();
  const [loadFailed, setLoadFailed] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const savingRef = React.useRef(false);

  React.useEffect(() => {
    const request = new AbortController();
    const load = async () => {
      try {
        const settings = await loadDesktopSettings();
        if (request.signal.aborted) return;
        const value = settings?.nodeAgentSlots ?? await readAgentSlots(request.signal);
        if (!request.signal.aborted) setSlots(value);
      } catch {
        if (!request.signal.aborted) setLoadFailed(true);
      }
    };
    void load();
    return () => request.abort();
  }, []);

  const save = async (value: number) => {
    const next = Math.round(value);
    if (next === slots || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setSlots(next);
    try {
      const result = await updateDesktopSettings({ nodeAgentSlots: next });
      if (!result.ok) setSlots(slots);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return { slots, loadFailed, saving, save };
}
