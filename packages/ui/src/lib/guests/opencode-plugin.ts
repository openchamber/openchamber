import { z } from 'zod';
import type {
  GuestOpenCodePluginOptionsSnapshot,
  GuestOpenCodePluginOptionsUpdate,
  HostRequestErrorCode,
} from '@openchamber/sdk';
import { openCodePluginOptionsSnapshotSchema } from '@openchamber/sdk/schemas';

import { runtimeFetch } from '@/lib/runtime-fetch';

import type { InstalledGuest, OpenCodePluginDeliveryState, OpenCodePlugins } from './types.ts';

export type OpenCodePluginNotice =
  | { kind: 'added'; path: string }
  | { kind: 'inGlobalConfig'; path: string }
  | { kind: 'remote' }
  | { kind: 'offer'; delivery: 'none' | 'restart' };

export const openCodePluginNotice = ({ guest, plugins, active, added }: {
  guest: InstalledGuest;
  plugins: OpenCodePlugins | null;
  active: boolean;
  added: string | null;
}): OpenCodePluginNotice | null => {
  if (!guest.opencodePlugin || !plugins) return null;
  if (added) return { kind: 'added', path: added };
  if (plugins.inGlobalConfig.includes(guest.id) && plugins.globalConfigPath) return { kind: 'inGlobalConfig', path: plugins.globalConfigPath };
  if (!active) return null;
  if (plugins.delivery === 'remote') return { kind: 'remote' };
  if (plugins.delivery === 'file') return null;
  return { kind: 'offer', delivery: plugins.delivery };
};

const addedSchema = z.object({ path: z.string().min(1) });
const failureSchema = z.object({ error: z.string(), message: z.string().optional() });
const deliverySchema = z.enum(['file', 'restart', 'none', 'remote']);
const secretStorageSchema = z.enum(['system', 'mounted', 'unavailable', 'locked', 'unsupported', 'starting']);
export type PluginSecretStorage = z.infer<typeof secretStorageSchema>;
const optionsResponseSchema = z.object({
  delivery: deliverySchema,
  secretStorage: secretStorageSchema.optional(),
  unreadableSecrets: z.array(z.string()).optional(),
}).and(openCodePluginOptionsSnapshotSchema);

type GuestOpenCodePluginOptionsResponse = GuestOpenCodePluginOptionsSnapshot & {
  delivery: OpenCodePluginDeliveryState;
  secretStorage?: PluginSecretStorage | undefined;
  unreadableSecrets?: string[] | undefined;
};

type GuestOpenCodePluginOptionsCallResult =
  | { ok: true; data: GuestOpenCodePluginOptionsResponse }
  | { ok: false; code: HostRequestErrorCode; message: string; storageFailed?: boolean };

type PluginOptionsFailurePayload = z.infer<typeof failureSchema>;

const pluginOptionsFailure = (
  status: number,
  failure: PluginOptionsFailurePayload | null,
  fallback: string,
): GuestOpenCodePluginOptionsCallResult => {
  const error = failure?.error ?? '';
  const message = failure?.message ?? fallback;
  if (error === 'vault-unavailable') return { ok: false, code: 'HOST_REJECTED', message, storageFailed: true };
  if (status === 404 || error === 'not-found' || error === 'no-plugin') {
    return { ok: false, code: 'NOT_FOUND', message };
  }
  if (status === 403 || error === 'enterprise-mode') {
    return { ok: false, code: 'NOT_GRANTED', message };
  }
  return { ok: false, code: 'HOST_REJECTED', message };
};

export const loadGuestOpenCodePluginOptions = async (
  guestId: string,
): Promise<GuestOpenCodePluginOptionsCallResult> => {
  try {
    const response = await runtimeFetch(`/api/guests/${guestId}/opencode-plugin/options`, {
      headers: { Accept: 'application/json' },
    });
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const failure = failureSchema.safeParse(body);
      return pluginOptionsFailure(response.status, failure.success ? failure.data : null, 'Could not read OpenCode plugin options.');
    }
    const parsed = optionsResponseSchema.safeParse(body);
    if (!parsed.success) {
      return { ok: false, code: 'HOST_REJECTED', message: 'OpenCode plugin options response was invalid.' };
    }
    return { ok: true, data: parsed.data };
  } catch {
    return { ok: false, code: 'HOST_REJECTED', message: 'Could not read OpenCode plugin options.' };
  }
};

export const updateGuestOpenCodePluginOptions = async (
  guestId: string,
  update: GuestOpenCodePluginOptionsUpdate,
): Promise<GuestOpenCodePluginOptionsCallResult> => {
  try {
    const response = await runtimeFetch(`/api/guests/${guestId}/opencode-plugin/options`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(update),
    });
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const failure = failureSchema.safeParse(body);
      return pluginOptionsFailure(response.status, failure.success ? failure.data : null, 'Could not update OpenCode plugin options.');
    }
    const parsed = optionsResponseSchema.safeParse(body);
    if (!parsed.success) {
      return { ok: false, code: 'HOST_REJECTED', message: 'OpenCode plugin options response was invalid.' };
    }
    return { ok: true, data: parsed.data };
  } catch {
    return { ok: false, code: 'HOST_REJECTED', message: 'Could not update OpenCode plugin options.' };
  }
};

type AddPluginToGlobalConfigResult =
  | { ok: true; path: string }
  | { ok: false; reason: string | null };

export const addGuestPluginToGlobalConfig = async (guest: InstalledGuest): Promise<AddPluginToGlobalConfigResult> => {
  try {
    const response = await runtimeFetch(`/api/guests/${guest.id}/opencode-plugin/global-config`, {
      method: 'POST',
      headers: { Accept: 'application/json' },
    });
    const body: unknown = await response.json().catch(() => null);
    if (response.ok) {
      const parsed = addedSchema.safeParse(body);
      return parsed.success ? { ok: true, path: parsed.data.path } : { ok: false, reason: null };
    }
    const failure = failureSchema.safeParse(body);
    return { ok: false, reason: failure.success ? failure.data.message ?? null : null };
  } catch {
    return { ok: false, reason: null };
  }
};
