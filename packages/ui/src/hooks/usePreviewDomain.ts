import React from 'react';
import { loadDesktopSettings, updateDesktopSettings } from '@/lib/persistence';

export function usePreviewDomain() {
  const [value, setValue] = React.useState<string>();
  const [invalid, setInvalid] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const saved = React.useRef('');
  React.useEffect(() => {
    let active = true;
    void loadDesktopSettings().then((settings) => {
      if (!active) return;
      if (settings) {
        saved.current = settings.machinePreviewDomain ?? '';
        setValue(saved.current);
      } else setFailed(true);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, []);
  const save = async () => {
    const next = value?.trim();
    if (next === undefined || next === saved.current) return;
    if (next && (!URL.canParse(next) || !/^https:\/\/(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}(?::\d{1,5})?\/?$/i.test(next))) {
      setInvalid(true);
      return;
    }
    setSaving(true);
    const result = await updateDesktopSettings({ machinePreviewDomain: next }).catch(() => ({ ok: false }));
    setSaving(false);
    setFailed(!result.ok);
    if (result.ok) saved.current = next;
    setValue(saved.current);
  };
  return { value, setValue, invalid, setInvalid, failed, saving, save };
}
