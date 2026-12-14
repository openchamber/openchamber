import { z } from 'zod';

import { getDesktopBridge, hasDesktopInvoke, invokeDesktop, isDesktopShell } from '@/lib/desktop';
import { desktopHostsGet, desktopHostsPatch, normalizeHostUrl, type DesktopHost } from '@/lib/desktopHosts';
import { clearDirectProxyExpiry } from '@/lib/direct-proxy-expiry';

const statusSchema = z.object({
  directSession: z.boolean().optional(),
  hostId: z.string().nullish(),
});

const loginSchema = z.object({
  hostId: z.string().optional(),
  status: z.string(),
  serverId: z.string().optional(),
  origin: z.string().optional(),
});

const optInSchema = z.object({
  ok: z.boolean().optional(),
  hostId: z.string().optional(),
  enabled: z.boolean().optional(),
});

export type DirectProxyLoginResult = z.infer<typeof loginSchema>;

export type DirectProxyHostState = {
  host: DesktopHost;
  supported: boolean;
  active: boolean;
};

export const directProxyHostState = async (hostId: string): Promise<DirectProxyHostState | null> => {
  if (!isDesktopShell() || !hasDesktopInvoke()) return null;
  const bridge = getDesktopBridge();
  if (!bridge?.listen) return null;
  const config = await desktopHostsGet();
  const host = config.hosts.find((entry) => entry.id === hostId) ?? null;
  if (!host || host.relay || host.sshForwarded) return null;
  const url = normalizeHostUrl(host.apiUrl || host.url);
  if (!url || !url.toLowerCase().startsWith('https://')) return null;
  const status = statusSchema.safeParse(await invokeDesktop('desktop_direct_session_status', { url }).catch(() => null));
  if (!status.success) return null;
  return { host, supported: true, active: status.data.directSession === true };
};

export const setDirectProxySignIn = async (hostId: string, enabled: boolean): Promise<boolean> => {
  const parsed = optInSchema.safeParse(await invokeDesktop('desktop_direct_session_set_opt_in', { hostId, enabled }).catch(() => null));
  const ok = parsed.success && parsed.data.ok === true;
  if (ok && !enabled) clearDirectProxyExpiry(hostId);
  return ok;
};

export const startDirectProxySignIn = async (hostId: string): Promise<boolean> => {
  const parsed = z.object({ status: z.string().optional() }).safeParse(
    await invokeDesktop('desktop_direct_session_login', { hostId }).catch(() => null),
  );
  return parsed.success && parsed.data.status === 'opened';
};

export const rememberDirectProxyIdentity = async (host: DesktopHost, serverId: string): Promise<DesktopHost | null> => {
  const config = await desktopHostsPatch({ upsert: [{ ...host, serverId }] });
  return config.hosts.find((entry) => entry.id === host.id) ?? null;
};

export const subscribeDirectProxyLogin = async (
  hostId: string,
  handler: (result: DirectProxyLoginResult) => void,
): Promise<() => void> => {
  const listen = getDesktopBridge()?.listen;
  if (!listen) return () => {};
  return listen('openchamber:direct-session', (event) => {
    const parsed = loginSchema.safeParse(event.payload);
    if (!parsed.success || parsed.data.hostId !== hostId) return;
    handler(parsed.data);
  });
};
