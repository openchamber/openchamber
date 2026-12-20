import React from 'react';
import { opencodeClient } from '@/lib/opencode/client';
import { reportSettingsSaveState } from '@/lib/persistence';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { useSettingsDirectory } from './useSettingsDirectory';
import { remoteDirectoryHeaders } from '@/lib/locations/location';
import { isVSCodeRuntime } from '@/lib/desktop';
import { z } from 'zod';
import { useSettingsTarget } from '@/lib/settings/machine-target';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { readMcpFlag, supportsMcpSkillsFlag } from '@/lib/opencode/mcp-flags';

export const useMcpSkillsFlagAvailability = (open: boolean) => {
  const target = useSettingsTarget('library');
  const directory = isVSCodeRuntime() ? null : target.routeDirectory;
  const active = open && (isVSCodeRuntime() || target.available);
  const runtime = getRuntimeKey();
  const [supported, setSupported] = React.useState<{ runtime: string; directory: string | null } | null>(null);
  React.useEffect(() => {
    setSupported(null);
    if (!active) return;
    let cancelled = false;
    void supportsMcpSkillsFlag(directory).then((available) => {
      if (!cancelled && available) setSupported({ runtime, directory });
    }, (error) => console.warn('Could not check MCP skills support', error));
    return () => { cancelled = true; };
  }, [active, directory, runtime]);
  return active && supported?.runtime === runtime && supported.directory === directory;
};

type ExperimentalFlagSetting = { flag: 'mcp_skills' | 'mcp_apps'; route: '/api/config/skill-mcp' | '/api/config/mcp-apps' };

export const MCP_SKILLS_SETTING: ExperimentalFlagSetting = { flag: 'mcp_skills', route: '/api/config/skill-mcp' };
export const MCP_APPS_SETTING: ExperimentalFlagSetting = { flag: 'mcp_apps', route: '/api/config/mcp-apps' };

export const useExperimentalFlagSetting = ({ flag, route }: ExperimentalFlagSetting, onSaved: () => void) => {
  const directory = useSettingsDirectory();
  const [enabled, setEnabled] = React.useState<boolean | null>(null);
  const latestWrite = React.useRef(0);

  React.useEffect(() => {
    let cancelled = false;
    const read = isVSCodeRuntime()
      ? readMcpFlag(directory, flag)
      : runtimeFetch(route, { headers: remoteDirectoryHeaders(directory) ?? {} }).then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return z.object({ enabled: z.boolean() }).parse(await res.json()).enabled;
      });
    read.then(
      (value) => {
        if (!cancelled && latestWrite.current === 0) setEnabled(value);
      },
      (error) => console.warn(`[${flag}] failed to read config`, error),
    );
    return () => {
      cancelled = true;
    };
  }, [directory, flag, route]);

  const save = async (next: boolean) => {
    const previous = enabled;
    const write = ++latestWrite.current;
    setEnabled(next);
    reportSettingsSaveState('saving');
    try {
      const response = await runtimeFetch(route, {
        method: 'PUT',
        headers: { ...remoteDirectoryHeaders(directory), 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ enabled: next }),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      reportSettingsSaveState('saved');
      opencodeClient.clearConfigCache();
      onSaved();
    } catch (error) {
      console.warn(`[${flag}] failed to save`, error);
      reportSettingsSaveState('error');
      if (write === latestWrite.current) setEnabled(previous);
    }
  };

  return { enabled, save };
};
