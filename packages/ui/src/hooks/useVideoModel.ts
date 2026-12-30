import React from 'react';
import { z } from 'zod';
import { opencodeClient } from '@/lib/opencode/client';
import { reportSettingsSaveState } from '@/lib/persistence';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { captureRuntimeInstance } from '@/lib/runtime-switch';

const videoConfig = z.object({ model: z.string().nullable(), disabled: z.boolean() });

export function useVideoModel() {
  const [saving, setSaving] = React.useState(false);
  const [config, setConfig] = React.useState<z.infer<typeof videoConfig> | null>();
  const [models, setModels] = React.useState<Awaited<ReturnType<typeof opencodeClient.listMediaModels>> | null>();
  React.useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void runtimeFetch('/api/config/video-model', { signal }).then(async response => {
      if (!response.ok) throw new Error('Video setting unavailable');
      return videoConfig.parse(await response.json());
    }).then(value => { if (!signal.aborted) setConfig(value); }, () => { if (!signal.aborted) setConfig(null); });
    void opencodeClient.listMediaModels('video').then(
      values => { if (!signal.aborted) setModels(values); },
      () => { if (!signal.aborted) setModels(null); },
    );
    return () => controller.abort();
  }, []);

  const choose = async (model: string | null) => {
    if (!config || config.disabled || saving || config.model === model) return;
    const current = captureRuntimeInstance();
    setSaving(true);
    reportSettingsSaveState('saving');
    try {
      const response = await runtimeFetch('/api/config/video-model', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model }),
      });
      if (!current()) return;
      if (!response.ok) throw new Error('Video setting was not saved');
      setConfig({ ...config, model });
      opencodeClient.clearConfigCache();
      reportSettingsSaveState('saved');
    } catch {
      if (current()) reportSettingsSaveState('error');
    } finally {
      setSaving(false);
    }
  };
  return { config, models, saving, choose };
}
