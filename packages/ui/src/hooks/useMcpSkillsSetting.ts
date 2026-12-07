import React from 'react';
import { opencodeClient } from '@/lib/opencode/client';
import { reportSettingsSaveState } from '@/lib/persistence';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { useSettingsDirectory } from './useSettingsDirectory';
import { remoteDirectoryHeaders } from '@/lib/locations/location';
import { isVSCodeRuntime } from '@/lib/desktop';
import { z } from 'zod';

export const useMcpSkillsSetting = (onSaved: () => void) => {
  const directory = useSettingsDirectory();
  const [enabled, setEnabled] = React.useState<boolean | null>(null);
  const latestWrite = React.useRef(0);

  React.useEffect(() => {
    let cancelled = false;
    const read = isVSCodeRuntime()
      ? opencodeClient.getConfig(directory).then((config) => config.experimental?.mcp_skills === true)
      : runtimeFetch('/api/config/skill-mcp', { headers: remoteDirectoryHeaders(directory) ?? {} }).then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return z.object({ enabled: z.boolean() }).parse(await res.json()).enabled;
      });
    read.then(
      (value) => {
        if (!cancelled && latestWrite.current === 0) setEnabled(value);
      },
      (error) => console.warn('[mcp-skills] failed to read config', error),
    );
    return () => {
      cancelled = true;
    };
  }, [directory]);

  const save = async (next: boolean) => {
    const previous = enabled;
    const write = ++latestWrite.current;
    setEnabled(next);
    reportSettingsSaveState('saving');
    try {
      const response = await runtimeFetch('/api/config/skill-mcp', {
        method: 'PUT',
        headers: { ...remoteDirectoryHeaders(directory), 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ enabled: next }),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      reportSettingsSaveState('saved');
      opencodeClient.clearConfigCache();
      onSaved();
    } catch (error) {
      console.warn('[mcp-skills] failed to save', error);
      reportSettingsSaveState('error');
      if (write === latestWrite.current) setEnabled(previous);
    }
  };

  return { enabled, save };
};
