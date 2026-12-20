import { z } from 'zod';
import { normalizeHostUrl } from './desktop-hosts-storage.mjs';
import { resolveHostEntryForRuntimeKey } from './notification-host-routing.mjs';

const CONTEXT_WINDOW_PARAM = 'contextWindow';

const ownerIdSchema = z.string().regex(/^[A-Za-z0-9-]{8,64}$/);

const boundsSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  width: z.number().finite().positive(),
  height: z.number().finite().positive(),
  maximized: z.boolean().catch(false),
  fullscreen: z.boolean().optional().catch(undefined),
  boundsSource: z.string().optional(),
});

const stateSchema = z.object({
  owners: z.array(ownerIdSchema).catch([]),
  bounds: boundsSchema.nullable().catch(null),
}).catch({ owners: [], bounds: null });

export const isContextWindowOwnerId = (value) => ownerIdSchema.safeParse(value).success;

export const buildContextWindowUrl = (pageUrl, ownerId) => {
  const url = new URL(pageUrl);
  url.search = '';
  url.hash = '';
  url.searchParams.set(CONTEXT_WINDOW_PARAM, ownerId);
  return url.toString();
};

export const readContextWindowState = (value) => stateSchema.parse(value ?? {});

export const inheritContextWindowRuntime = (panelRuntime, { ownerRuntime, reportedRuntimeKey, readHosts }) => {
  if (panelRuntime.relayHostId || panelRuntime.runtimeKey) return panelRuntime;
  const apiBaseUrl = normalizeHostUrl(panelRuntime.apiBaseUrl);
  const runtimeKey = reportedRuntimeKey || ownerRuntime?.runtimeKey;
  if (!apiBaseUrl || !runtimeKey) return panelRuntime;
  if (!runtimeKey.startsWith('host:') && !runtimeKey.startsWith('url:')) return panelRuntime;
  if (!reportedRuntimeKey && normalizeHostUrl(ownerRuntime?.apiBaseUrl) !== apiBaseUrl) return panelRuntime;

  const host = resolveHostEntryForRuntimeKey(runtimeKey, { hosts: readHosts() });
  const matchesHost = normalizeHostUrl(host?.apiUrl) === apiBaseUrl || normalizeHostUrl(host?.url) === apiBaseUrl;
  return matchesHost ? { ...panelRuntime, runtimeKey } : panelRuntime;
};
