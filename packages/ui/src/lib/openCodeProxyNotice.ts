import { z } from 'zod';
import { toast } from '@/components/ui';
import { copyTextToClipboard } from '@/lib/clipboard';
import { isVSCodeRuntime } from '@/lib/desktop';
import { formatMessage, useI18nStore } from '@/lib/i18n/store';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { getRuntimeKey, subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import { getRuntimeUrlResolver } from '@/lib/runtime-url';
import { afterDelay } from '@/lib/timing/afterDelay';

const READ_ATTEMPTS = 3;
const RETRY_MS = 3_000;

const unsupportedProxySchema = z.object({
  openCodeProxy: z.object({ state: z.literal('unsupported-node'), nodeVersion: z.string().nullable().optional() }),
});

const watchShortageSchema = z.object({
  openCodeWatchShortage: z.object({ missing: z.literal('instances'), limit: z.number().nullable() }),
});

const RECOMMENDED_WATCH_LIMIT = 1024;
const WATCH_LIMIT_TOAST = 'opencode-watch-limit';

const warnedOfProxy = new Set<string>();
const warnedOfWatchLimit = new Set<string>();

export const readUnsupportedOpenCodeProxy = (health: unknown): { nodeVersion: string | null } | null => {
  const parsed = unsupportedProxySchema.safeParse(health);
  return parsed.success ? { nodeVersion: parsed.data.openCodeProxy.nodeVersion ?? null } : null;
};

export const raiseWatchLimitCommand = (limit: number | null) =>
  `echo fs.inotify.max_user_instances=${Math.max(RECOMMENDED_WATCH_LIMIT, (limit ?? 0) * 2)} | sudo tee /etc/sysctl.d/99-openchamber.conf && sudo sysctl -p /etc/sysctl.d/99-openchamber.conf`;

const showWatchLimit = (runtimeKey: string, command: string) => {
  const { dictionary } = useI18nStore.getState();
  const stopFollowing = subscribeRuntimeEndpointChanged(() => {
    if (runtimeKey === getRuntimeKey()) return;
    stopFollowing();
    warnedOfWatchLimit.delete(runtimeKey);
    toast.dismiss(WATCH_LIMIT_TOAST);
  });
  toast.warning(formatMessage(dictionary, 'opencode.watchLimit.title'), {
    id: WATCH_LIMIT_TOAST,
    description: formatMessage(dictionary, 'opencode.watchLimit.description', { command }),
    duration: Infinity,
    onDismiss: stopFollowing,
    action: {
      label: formatMessage(dictionary, 'updateDialog.actions.copyCommand'),
      onClick: async (event) => {
        event.preventDefault();
        if (!(await copyTextToClipboard(command)).ok) return;
        stopFollowing();
        toast.dismiss(WATCH_LIMIT_TOAST);
      },
    },
  });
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

type LaunchHealth =
  | { read: false }
  | { read: true; proxy: ReturnType<typeof readUnsupportedOpenCodeProxy>; watchCommand: string | null };

const readLaunchHealth = async (url: string): Promise<LaunchHealth> => {
  const response = await runtimeFetch(url).catch(() => null);
  const body = response?.ok ? await response.json().catch(() => null) : null;
  if (body === null) return { read: false };
  const watch = watchShortageSchema.safeParse(body);
  return {
    read: true,
    proxy: readUnsupportedOpenCodeProxy(body),
    watchCommand: watch.success ? raiseWatchLimitCommand(watch.data.openCodeWatchShortage.limit) : null,
  };
};

export const warnAboutOpenCodeLaunch = async (attempt = 1): Promise<void> => {
  if (isVSCodeRuntime()) return;
  const runtimeKey = getRuntimeKey();
  const url = getRuntimeUrlResolver().health();
  if (!url || (warnedOfProxy.has(runtimeKey) && warnedOfWatchLimit.has(runtimeKey))) return;
  const health = await readLaunchHealth(url);
  if (runtimeKey !== getRuntimeKey()) return;
  if (!health.read) {
    if (attempt < READ_ATTEMPTS) afterDelay(RETRY_MS, () => void warnAboutOpenCodeLaunch(attempt + 1));
    return;
  }
  const { proxy, watchCommand } = health;
  if (!proxy && !watchCommand) return;
  await whenDictionaryReady();
  if (runtimeKey !== getRuntimeKey()) return;
  const { dictionary } = useI18nStore.getState();
  if (proxy && !warnedOfProxy.has(runtimeKey)) {
    warnedOfProxy.add(runtimeKey);
    toast.warning(formatMessage(dictionary, 'opencode.proxy.unsupportedNode.title'), {
      description: formatMessage(dictionary, 'opencode.proxy.unsupportedNode.description', { version: proxy.nodeVersion ?? '?' }),
    });
  }
  if (watchCommand && !warnedOfWatchLimit.has(runtimeKey)) {
    warnedOfWatchLimit.add(runtimeKey);
    showWatchLimit(runtimeKey, watchCommand);
  }
};
