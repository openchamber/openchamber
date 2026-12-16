import type { SettingsAPI, SettingsLoadResult, SettingsPayload, SettingsUpdatePayload } from '@openchamber/ui/lib/api/types';
import { runtimeFetch } from '@openchamber/ui/lib/runtime-fetch';
import { SETTINGS_CLIENT_QUERY, SETTINGS_SURFACE_QUERY, getSettingsSurface, settingsClientId } from '@openchamber/ui/lib/settings/surface';

const SETTINGS_ENDPOINT = '/api/config/settings';




const settingsEndpoint = (): string => `${SETTINGS_ENDPOINT}?${SETTINGS_SURFACE_QUERY}=${getSettingsSurface()}&${SETTINGS_CLIENT_QUERY}=${settingsClientId}`;
const RELOAD_ENDPOINT = '/api/config/reload';

const sanitizePayload = (data: unknown): SettingsPayload => {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid settings response');
  return data as SettingsPayload;
};

export const createWebSettingsAPI = (): SettingsAPI => ({
  async load(): Promise<SettingsLoadResult> {
    const response = await runtimeFetch(settingsEndpoint(), {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });

    if (!response.ok) {
      throw new Error(`Failed to load settings: ${response.statusText}`);
    }

    const payload = sanitizePayload(await response.json());
    return {
      settings: payload,
      source: 'web',
    };
  },

  async save(changes: SettingsUpdatePayload, options?: { keepalive?: boolean }): Promise<SettingsPayload> {
    const response = await runtimeFetch(settingsEndpoint(), {
      method: 'PUT',
      keepalive: options?.keepalive === true,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(changes),
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({ error: response.statusText }));
      throw new Error(error.error || 'Failed to save settings');
    }

    const payload = sanitizePayload(await response.json());
    return payload;
  },

  async restartOpenCode(): Promise<{ restarted: boolean }> {
    const response = await runtimeFetch(RELOAD_ENDPOINT, { method: 'POST' });
    if (!response.ok) {
      const error = await response.json().catch(() => ({ error: response.statusText }));
      throw new Error(error.error || 'Failed to restart OpenCode');
    }
    return { restarted: true };
  },
});
