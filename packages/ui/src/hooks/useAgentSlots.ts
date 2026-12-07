import React from 'react';
import { readThisMachine } from '@/lib/locations/nodes-api';
import { updateDesktopSettings } from '@/lib/persistence';

export function useAgentSlots() {
  const [slots, setSlots] = React.useState<number>();
  const [loadFailed, setLoadFailed] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const savingRef = React.useRef(false);

  React.useEffect(() => {
    const request = new AbortController();
    const load = async () => {
      try {
        const { slots: status } = await readThisMachine(request.signal);
        if (!request.signal.aborted) setSlots(status.total);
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
