import React from 'react';
import { loadDesktopSettings, updateDesktopSettings } from '@/lib/persistence';

export function useAutoIncludesLocal() {
  const [included, setIncluded] = React.useState<boolean>();
  const [loadFailed, setLoadFailed] = React.useState(false);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    let cancelled = false;
    loadDesktopSettings().then((settings) => {
      if (!cancelled) setIncluded(settings?.autoIncludesLocal !== false);
    }, () => {
      if (!cancelled) setLoadFailed(true);
    });
    return () => { cancelled = true; };
  }, []);

  const save = async (next: boolean) => {
    if (saving || next === included) return;
    const previous = included;
    setSaving(true);
    setIncluded(next);
    try {
      const result = await updateDesktopSettings({ autoIncludesLocal: next });
      if (!result.ok) setIncluded(previous);
    } finally {
      setSaving(false);
    }
  };

  return { included, loadFailed, saving, save };
}
