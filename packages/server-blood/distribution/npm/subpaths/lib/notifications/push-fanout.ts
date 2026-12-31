import { binding } from '../../native.js';
import { isEnterpriseMode } from '../enterprise-mode.js';
import { genericNotificationTitle, truncateNotificationText } from './message.js';
import { hasErrorMessage } from './inputs.js';
import type * as Fanout from '../../../contracts/lib/notifications/push-fanout.js';
import type { ApnsPayload } from '../../../contracts/lib/notifications/apns-runtime.js';
import type { JsonValue } from '../../../contracts/lib/notifications/contracts.js';
export { extensionWebRoute } from '../../extension-route.js';

type Options = Parameters<typeof Fanout.createPushFanout>[0];
type Payload = Parameters<ReturnType<typeof Fanout.createPushFanout>>[0];
type Web = Fanout.TriggerPushPayload;
type Data = Web['data'];
const state = binding<(tags: Options['pushTags'], tag: string, claim: Payload['claim'],
  visible: Options['isAnyInteractiveClientVisible'], suppress: boolean) => { mobile: boolean; clear: JsonValue[] } | null>('account.fanoutState');
const phone = binding<(payload: Payload & { nid?: JsonValue | undefined }, name: string, title: string, enterprise: boolean,
  url: () => string | null, tags: Options['pushTags']) => ApnsPayload>('account.fanoutPhone');
const web = binding<(payload: Web, enterprise: boolean, clean: (data: Data) => Data, title: string,
  item: Payload['item'], linked: () => Data) => Web>('account.fanoutWeb');
export const itemWebRoute: typeof Fanout.itemWebRoute = ({ url, directory }) =>
  `/?${new URLSearchParams(directory ? { item: url, itemDir: directory } : { item: url })}`;
export const itemPhoneLink: typeof Fanout.itemPhoneLink = ({ url, directory }) =>
  `openchamber://tracker-item?${new URLSearchParams(directory ? { url, dir: directory } : { url })}`;
export const extensionPhoneLink: typeof Fanout.extensionPhoneLink = url => {
  const id = url.startsWith('/?') && new URLSearchParams(url.slice(2)).get('extension')?.trim();
  return id && /^[a-z][a-z0-9-]*$/.test(id) ? `openchamber://extension/${encodeURIComponent(id)}` : null;
};
export const workflowRunPhoneLink: typeof Fanout.workflowRunPhoneLink = url => {
  if (!url.startsWith('/?')) return null;
  const params = new URLSearchParams(url.slice(2));
  const run = params.get('workflowRun');
  const session = params.get('session');
  const dir = params.get('workflowDir');
  if (!run) return null;
  if (session) return `openchamber://session/${encodeURIComponent(session)}?${new URLSearchParams({ workflowRun: run })}`;
  return dir ? `openchamber://workflow-run/${encodeURIComponent(run)}?${new URLSearchParams({ dir })}` : null;
};
export const createPushFanout: typeof Fanout.createPushFanout = ({
  pushTags, isAnyInteractiveClientVisible, readSettings, sendPushToAllUiSessions, sendApnsToAllUiSessions,
}) => async ({ phoneBody, scenarioTitle, claim, ...source }, options) => {
  const suppress = options?.suppressMobilePushWhileDesktopActive ??
    (await readSettings?.().catch(() => null))?.suppressMobilePushWhileDesktopActive === true;
  const target = state(pushTags, source.tag ?? '', claim, isAnyInteractiveClientVisible, suppress);
  if (!target) return false;
  const payload = target.clear.length ? { ...source, clear: target.clear } : source;
  const title = scenarioTitle ?? genericNotificationTitle(payload.data.type);
  const { item, ...notice } = payload;
  if (claim) notice.data = { ...notice.data, nid: claim.nid };
  const browser = Promise.resolve(sendPushToAllUiSessions?.(web(notice, isEnterpriseMode(),
    ({ sessionName: _name, ...data }) => data, title, item, () => ({ ...notice.data, url: item ? itemWebRoute(item) : notice.data.url })),
  suppress ? { ...options, suppressMobilePushWhileDesktopActive: true } : options)).catch(error => {
    console.warn('[Push] web-push fanout failed:', (hasErrorMessage(error) ? error.message : undefined) ?? error);
  });
  const mobile = target.mobile && sendApnsToAllUiSessions ? Promise.resolve(sendApnsToAllUiSessions(phone({
    ...payload, phoneBody, scenarioTitle, nid: claim?.nid ?? payload.data.nid,
  }, scenarioTitle ? truncateNotificationText(payload.data.sessionName?.trim() ?? '', 120) : payload.data.sessionName?.trim() ?? '',
  title, isEnterpriseMode(), () => item ? itemPhoneLink(item) : workflowRunPhoneLink(payload.data.url) ?? extensionPhoneLink(payload.data.url),
  pushTags), options)).catch(error => {
    console.warn('[APNs] fanout failed:', (hasErrorMessage(error) ? error.message : undefined) ?? error);
  }) : undefined;
  return (await Promise.all([browser, mobile])).includes(true);
};
