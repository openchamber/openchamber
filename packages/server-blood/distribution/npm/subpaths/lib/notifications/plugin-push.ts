import { createHash, randomBytes } from 'node:crypto';
import { binding } from '../../native.js';
import { isPluginTag, OPEN_PUSH_TAGS_LIMIT } from './push-tags.js';
import type { createPluginPush as Factory } from '../../../contracts/lib/notifications/plugin-push.js';

type Tags = Parameters<typeof Factory>[0]['pushTags'];
const room = binding<(open: Tags['open'], session: string, keep: string, reserve: number, max: number, tags: Tags) =>
  boolean>('account.pluginRoom');
export function resolvePluginPushTag(tag?: string, namespace?: string) {
  const suffix = tag ? createHash('sha256').update(namespace ? `${namespace}\0${tag}` : tag).digest('hex').slice(0, 16)
    : randomBytes(8).toString('hex');
  return `${namespace ? 'plugin-ext-' : 'plugin-'}${suffix}`;
}
export const createPluginPush: typeof Factory = ({
  pushTags, fanoutPush, readSettings, isWindowFocused, readSessionSummary, phoneBodyOf, buildSessionDeepLinkUrl,
}) => {
  const latest = new Map<string, number>();
  let serial = 0;
  return async ({ title, body = '', tag, pushTag, webUrl, sessionId }) => {
    const settings = await readSettings();
    if (settings.notificationMode !== 'always' && isWindowFocused()) return;
    const key = pushTag && isPluginTag(pushTag) ? pushTag : resolvePluginPushTag(tag);
    const order = ++serial;
    latest.set(key, order);
    const summary = sessionId ? await readSessionSummary(sessionId) : null;
    await pushTags.restored;
    if (latest.get(key) !== order) return;
    latest.delete(key);
    const id = summary?.found ? sessionId : undefined;
    const claim = id && room(pushTags.open, id, key, pushTags.open.has(key) ? 0 : 1, OPEN_PUSH_TAGS_LIMIT, pushTags)
      ? pushTags.claimRestoredTag(key, { sessionId: id }) : undefined;
    if (!claim) pushTags.detach(key);
    const pending = fanoutPush({
      title, body, phoneBody: phoneBodyOf(title, body) || title, claim, tag: key,
      data: { url: webUrl ?? buildSessionDeepLinkUrl(id), sessionId: id, sessionName: summary?.found ? summary.name : '',
        type: 'plugin', nid: claim ? undefined : pushTags.nextNotificationId() },
    }, { requireNoSse: true, suppressMobilePushWhileDesktopActive: settings.suppressMobilePushWhileDesktopActive === true });
    if (claim && id) room(pushTags.open, id, '', 0, OPEN_PUSH_TAGS_LIMIT, pushTags);
    await pending;
  };
};
