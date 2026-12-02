import { z } from 'zod';
import { toast } from '@/components/ui';
import { isVSCodeRuntime } from '@/lib/desktop';
import { formatMessage, useI18nStore } from '@/lib/i18n/store';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { getRuntimeUrlResolver } from '@/lib/runtime-url';
import { afterDelay } from '@/lib/timing/afterDelay';

const READ_ATTEMPTS = 3;
const RETRY_MS = 3_000;

const unsupportedProxySchema = z.object({
  openCodeProxy: z.object({ state: z.literal('unsupported-node'), nodeVersion: z.string().nullable().optional() }),
});

const warnedRuntimes = new Set<string>();

export const readUnsupportedOpenCodeProxy = (health: unknown): { nodeVersion: string | null } | null => {
  const parsed = unsupportedProxySchema.safeParse(health);
  return parsed.success ? { nodeVersion: parsed.data.openCodeProxy.nodeVersion ?? null } : null;
};

const whenDictionaryReady = () => new Promise<void>((resolve) => {
  if (useI18nStore.getState().loadingLocale === null) {
    resolve();
    return;
  }
  const stop = useI18nStore.subscribe((state) => {
    if (state.loadingLocale !== null) return;
    stop();
    resolve();
  });
});

type ProxyHealth = { read: false } | { read: true; unsupported: { nodeVersion: string | null } | null };

const readProxyHealth = async (url: string): Promise<ProxyHealth> => {
  const response = await runtimeFetch(url).catch(() => null);
  const body = response?.ok ? await response.json().catch(() => null) : null;
  return body === null ? { read: false } : { read: true, unsupported: readUnsupportedOpenCodeProxy(body) };
};

export const warnWhenOpenCodeCannotUseProxy = async (attempt = 1): Promise<void> => {
  if (isVSCodeRuntime()) return;
  const runtimeKey = getRuntimeKey();
  const url = getRuntimeUrlResolver().health();
  if (!url || warnedRuntimes.has(runtimeKey)) return;
  const health = await readProxyHealth(url);
  if (runtimeKey !== getRuntimeKey()) return;
  if (!health.read) {
    if (attempt < READ_ATTEMPTS) afterDelay(RETRY_MS, () => void warnWhenOpenCodeCannotUseProxy(attempt + 1));
    return;
  }
  const { unsupported } = health;
  if (!unsupported || warnedRuntimes.has(runtimeKey)) return;
  await whenDictionaryReady();
  if (runtimeKey !== getRuntimeKey() || warnedRuntimes.has(runtimeKey)) return;
  warnedRuntimes.add(runtimeKey);
  const { dictionary } = useI18nStore.getState();
  toast.warning(formatMessage(dictionary, 'opencode.proxy.unsupportedNode.title'), {
    description: formatMessage(dictionary, 'opencode.proxy.unsupportedNode.description', { version: unsupported.nodeVersion ?? '?' }),
  });
};
