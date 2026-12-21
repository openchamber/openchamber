import React from 'react';
import { useOptionalThemeSystem } from '@/contexts/useThemeSystem';
import { readMachineLogo, removeProviderLogo, uploadProviderLogo } from '@/lib/customProviderLogos';

export function useMachineProviderLogo(providerId: string, directory: string | null, runtime: string | null) {
  const theme = useOptionalThemeSystem()?.currentTheme.metadata.variant ?? 'dark';
  const key = JSON.stringify([providerId, directory, runtime]);
  const [snapshot, setSnapshot] = React.useState<{ key: string; url: string | null; exists: boolean } | null>(null);
  const [writes, setWrites] = React.useState<Record<string, { status: 'saving' | 'saved' | 'failed'; revision: number }>>({});
  const [failedRead, setFailedRead] = React.useState<string | null>(null);
  const write = writes[key];
  const revision = write?.revision ?? 0;
  React.useEffect(() => {
    if (!directory || !providerId) return;
    const read = new AbortController();
    void readMachineLogo(providerId, directory, theme, read.signal).then((result) => {
      if (!read.signal.aborted) {
        setSnapshot({ key, exists: result !== null, url: result?.url ?? null });
        setFailedRead(null);
      }
    }).catch(() => { if (!read.signal.aborted) setFailedRead(key); });
    return () => read.abort();
  }, [providerId, directory, revision, theme, key]);
  async function save(file?: File) {
    if (!directory || write?.status === 'saving') return;
    setWrites((current) => ({ ...current, [key]: { revision, status: 'saving' } }));
    try {
      if (file) await uploadProviderLogo(providerId, file, directory);
      else await removeProviderLogo(providerId, directory);
      setWrites((current) => ({ ...current, [key]: { revision: revision + 1, status: 'saved' } }));
    } catch {
      setWrites((current) => ({ ...current, [key]: { revision, status: 'failed' } }));
    }
  }
  return { preview: snapshot?.key === key ? snapshot.url : null, exists: snapshot?.key === key && snapshot.exists, busy: write?.status === 'saving', failed: write?.status === 'failed' || failedRead === key, save };
}
