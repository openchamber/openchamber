import { createHash } from 'node:crypto';
import { binding } from '../../native.js';
import { pullRequestNotificationTitle } from './pull-request-locales.js';
import type { createPullRequestNotifier as Factory } from '../../../contracts/lib/notifications/pull-request-notice.js';

type Options = Parameters<typeof Factory>[0];
const stage = binding<(settings: Awaited<ReturnType<Options['readSettings']>>, focused: () => boolean, preference: string) => boolean | null>('account.goalStage');
const prepare = binding<(title: string, body: string, tag: string, url: string | undefined, directory: string | null | undefined,
  requireHidden: boolean, enabled: unknown, show: Options['showInOpenClients']) => Parameters<Options['fanoutPush']>[0]>('account.prNotice');
export const createPullRequestNotifier: typeof Factory = ({
  readSettings, isWindowFocused, showInOpenClients, fanoutPush, sendToChannels,
}) => async ({ item, event, url, directory }) => {
  const settings = await readSettings();
  const hidden = stage(settings, isWindowFocused, 'notifyOnPullRequests');
  if (hidden === null) return;
  const title = pullRequestNotificationTitle(String(settings.locale), event);
  if (!title) return;
  const body = `${item.owner}/${item.repo}#${item.number}`;
  const digest = createHash('sha256').update(`${item.instance}\n${body}`).digest('hex').slice(0, 16);
  const tag = `pull-request-${digest}-${event}`;
  const payload = prepare(title, body, tag, url, directory, hidden, settings.nativeNotificationsEnabled, showInOpenClients);
  await fanoutPush(payload, { requireNoSse: true });
  sendToChannels({ kind: 'pull-request', title, body, tag }, settings);
};
