import React from 'react';
import { readMachineAccess, saveMachineAccess } from '@/lib/locations/machine-work-api';
import { reportSettingsSaveState } from '@/lib/persistence';

export function useMachineAccess(enabled: boolean) {
  const [allowed, setAllowed] = React.useState<boolean>();
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    readMachineAccess(controller.signal).then(setAllowed, () => undefined);
    return () => controller.abort();
  }, [enabled]);

  const save = async (next: boolean) => {
    if (saving || next === allowed) return;
    const previous = allowed;
    setSaving(true);
    setAllowed(next);
    reportSettingsSaveState('saving');
    try {
      setAllowed(await saveMachineAccess(next));
      reportSettingsSaveState('saved');
    } catch {
      setAllowed(previous);
      reportSettingsSaveState('error');
    } finally {
      setSaving(false);
    }
  };

  return { allowed, saving, save };
}
