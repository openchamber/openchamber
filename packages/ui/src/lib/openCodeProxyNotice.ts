import { z } from 'zod';
import { toast } from '@/components/ui';
import { isVSCodeRuntime } from '@/lib/desktop';
import { formatMessage, useI18nStore } from '@/lib/i18n/store';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { getRuntimeUrlResolver } from '@/lib/runtime-url';

const unsupportedProxySchema = z.object({
  lastOpenCodeLaunchDiagnostics: z.object({
    proxy: z.object({ state: z.literal('unsupported-node'), nodeVersion: z.string().nullable() }),
  }),
});

const warnedRuntimes = new Set<string>();

export const readUnsupportedOpenCodeProxy = (health: unknown): { nodeVersion: string | null } | null => {
  const parsed = unsupportedProxySchema.safeParse(health);
  return parsed.success ? { nodeVersion: parsed.data.lastOpenCodeLaunchDiagnostics.proxy.nodeVersion } : null;
};

export const warnWhenOpenCodeCannotUseProxy = async (): Promise<void> => {
  if (isVSCodeRuntime()) return;
  const runtimeKey = getRuntimeKey();
  const url = getRuntimeUrlResolver().health();
  if (!url || warnedRuntimes.has(runtimeKey)) return;
  const response = await runtimeFetch(url).catch(() => null);
  const unsupported = response?.ok ? readUnsupportedOpenCodeProxy(await response.json().catch(() => null)) : null;
  if (!unsupported || runtimeKey !== getRuntimeKey() || warnedRuntimes.has(runtimeKey)) return;
  warnedRuntimes.add(runtimeKey);
  const { dictionary } = useI18nStore.getState();
  toast.warning(formatMessage(dictionary, 'opencode.proxy.unsupportedNode.title'), {
    description: formatMessage(dictionary, 'opencode.proxy.unsupportedNode.description', { version: unsupported.nodeVersion ?? '?' }),
  });
};
