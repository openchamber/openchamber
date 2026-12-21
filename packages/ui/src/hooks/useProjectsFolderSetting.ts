import React from 'react';
import { loadDesktopSettings, updateDesktopSettings } from '@/lib/persistence';

export function useProjectsFolderSetting() {
  const [value, setValue] = React.useState<string>();
  const [loadFailed, setLoadFailed] = React.useState(false);
  const saved = React.useRef('');

  React.useEffect(() => {
    let cancelled = false;
    loadDesktopSettings().then((settings) => {
      if (cancelled) return;
      saved.current = settings?.nodeProjectsRoot ?? '';
      setValue(saved.current);
    }, () => {
      if (!cancelled) setLoadFailed(true);
    });
    return () => { cancelled = true; };
  }, []);

  const save = async () => {
    const next = (value ?? '').trim();
    if (value === undefined || next === saved.current) return;
    const result = await updateDesktopSettings({ nodeProjectsRoot: next });
    if (result.ok) saved.current = next;
    else setValue(saved.current);
  };

  return { value, setValue, loadFailed, save };
}
