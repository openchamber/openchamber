import React from 'react';
import { z } from 'zod';
import { loadDesktopSettings, updateDesktopSettings } from '@/lib/persistence';
import { runtimeFetch } from '@/lib/runtime-fetch';

const deliverySchema = z.object({ delivery: z.string() });

const openCodeReadsManagedConfig = async (): Promise<boolean> => {
  const response = await runtimeFetch('/api/config/external-opencode-plugin', { headers: { Accept: 'application/json' } });
  const parsed = deliverySchema.safeParse(await response.json());
  return !parsed.success || parsed.data.delivery === 'file';
};

export function useSessionTitleModel() {
  const [model, setModelState] = React.useState<string | undefined>();
  const [variant, setVariantState] = React.useState<string | undefined>();
  const [loading, setLoading] = React.useState(true);
  const [renameOnly, setRenameOnly] = React.useState(false);

  React.useEffect(() => {
    let cancelled = false;
    loadDesktopSettings().then((settings) => {
      if (cancelled) return;
      setModelState(settings?.titleModelOverride?.trim() || undefined);
      setVariantState(settings?.titleModelVariant?.trim() || undefined);
      setLoading(false);
    }, (error) => console.warn('Failed to load the session title model:', error));
    openCodeReadsManagedConfig().then(
      (reads) => { if (!cancelled) setRenameOnly(!reads); },
      (error) => console.warn('Failed to read how OpenCode gets its config:', error),
    );
    return () => { cancelled = true; };
  }, []);

  const setModel = React.useCallback((next: string | undefined) => {
    setModelState(next);
    setVariantState(undefined);
    void updateDesktopSettings({ titleModelOverride: next ?? '', titleModelVariant: '' });
  }, []);

  const setVariant = React.useCallback((next: string | undefined) => {
    setVariantState(next);
    void updateDesktopSettings({ titleModelVariant: next ?? '' });
  }, []);

  return { model, variant, loading, renameOnly, setModel, setVariant };
}
