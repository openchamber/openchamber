import { isEnterpriseMode } from '../enterprise-mode.js';
import { isGuestPanelId } from '../guests/catalog.js';
import { genericNotificationTitle, truncateNotificationText } from './message.js';
import { hasErrorMessage } from './inputs.js';
import type { JsonValue } from './contracts.js';
import type { createApnsRuntime } from './apns-runtime.js';
import type { ExtensionNotificationDelivery } from './extension-channels.js';
import type { createPushRuntime } from './push-runtime.js';
import type { createPushTags, PushClaim } from './push-tags.js';
import type { PushContent } from './push-seal.js';

export type NotificationKind = ExtensionNotificationDelivery['notification']['kind'];
export type PushOptions = Parameters<ReturnType<typeof createPushRuntime>['sendPushToAllUiSessions']>[1];

export interface PushItemTarget {
  url: string;
  directory?: string | undefined;
}

export interface TriggerPushPayload {
  title: string;
  body: string;
  tag: string;
  clear?: JsonValue[];
  data: {
    url: string;
    type: NotificationKind | 'plugin';
    sessionId?: string | undefined;
    sessionName?: string;
    messageId?: string | undefined;
    nid?: JsonValue | undefined;
  };
}

export const itemWebRoute = ({ url, directory }: PushItemTarget) => {
  const params = new URLSearchParams({ item: url });
  if (directory) params.set('itemDir', directory);
  return `/?${params.toString()}`;
};

export const itemPhoneLink = ({ url, directory }: PushItemTarget) => {
  const params = new URLSearchParams({ url });
  if (directory) params.set('dir', directory);
  return `openchamber://tracker-item?${params.toString()}`;
};

export const extensionWebRoute = (guestId: string): string => `/?${new URLSearchParams({ extension: guestId }).toString()}`;

export const extensionPhoneLink = (webUrl: string): string | null => {
  if (!webUrl.startsWith('/?')) return null;
  const guestId = new URLSearchParams(webUrl.slice(2)).get('extension')?.trim() ?? '';
  if (!isGuestPanelId(guestId)) return null;
  return `openchamber://extension/${encodeURIComponent(guestId)}`;
};

export const workflowRunPhoneLink = (webUrl: string): string | null => {
  if (!webUrl.startsWith('/?')) return null;
  const query = new URLSearchParams(webUrl.slice(2));
  const runId = query.get('workflowRun');
  const sessionId = query.get('session');
  if (runId && sessionId) return `openchamber://session/${encodeURIComponent(sessionId)}?${new URLSearchParams({ workflowRun: runId }).toString()}`;
  const directory = query.get('workflowDir');
  if (!runId || !directory) return null;
  return `openchamber://workflow-run/${encodeURIComponent(runId)}?${new URLSearchParams({ dir: directory }).toString()}`;
};

interface PushFanoutDependencies {
  pushTags: ReturnType<typeof createPushTags>;
  isAnyInteractiveClientVisible?: ((includeDesktopActivity?: boolean) => boolean) | undefined;
  readSettings?: () => Promise<{ suppressMobilePushWhileDesktopActive?: JsonValue | undefined }>;
  sendPushToAllUiSessions?: ((payload: TriggerPushPayload, options: PushOptions) => PromiseLike<boolean | void> | boolean | void) | undefined;
  sendApnsToAllUiSessions?: ReturnType<typeof createApnsRuntime>['sendApnsToAllUiSessions'] | undefined;
}

type FanoutPayload = TriggerPushPayload & { phoneBody: string; item?: PushItemTarget | undefined; scenarioTitle?: string | undefined };

const sealedContentOf = (payload: FanoutPayload, title: string): PushContent => {
  const sealed: PushContent = { title, body: payload.phoneBody };
  const url = payload.item
    ? itemPhoneLink(payload.item)
    : workflowRunPhoneLink(payload.data.url) ?? extensionPhoneLink(payload.data.url);
  if (url) sealed.url = url;
  return sealed;
};

export const createPushFanout = ({
  pushTags, isAnyInteractiveClientVisible, readSettings, sendPushToAllUiSessions, sendApnsToAllUiSessions,
}: PushFanoutDependencies) => {
  const toApnsGenericPayload = (payload: FanoutPayload & { nid: JsonValue | undefined }, genericTitle: string) => {
    const data = payload.data;
    const name = data.sessionName?.trim() ?? '';
    const knownSessionName = payload.scenarioTitle ? truncateNotificationText(name, 120) : name;
    const sessionName = knownSessionName || (data.type === 'pull-request' || (data.type === 'plugin' && !data.sessionId) ? '' : 'Session');
    const phoneBody = payload?.phoneBody ?? '';
    return {
      title: genericTitle,
      body: isEnterpriseMode() ? '' : sessionName,
      sealed: phoneBody && !isEnterpriseMode() ? sealedContentOf(payload, knownSessionName || genericTitle) : undefined,
      badge: pushTags.countBadge(payload.tag),
      tag: payload?.tag,
      data: {
        sessionId: data.sessionId,
        messageId: data.messageId,
        tag: payload?.tag,
        nid: payload?.nid,
        clear: payload?.clear?.join(','),
      },
    };
  };

  const toWebPushPayload = ({ item, ...payload }: TriggerPushPayload & { item?: PushItemTarget | undefined }, genericTitle: string): TriggerPushPayload => {
    if (!isEnterpriseMode()) return item ? { ...payload, data: { ...payload.data, url: itemWebRoute(item) } } : payload;
    const { sessionName: _sessionName, ...rest } = payload.data ?? {};
    const url = rest.url.startsWith('/?extension=') ? '/' : rest.url;
    return { ...payload, title: genericTitle, body: '', data: { ...rest, url } };
  };

  return async ({ phoneBody, scenarioTitle, claim, ...pushPayload }: FanoutPayload & { claim?: PushClaim | undefined }, options: PushOptions): Promise<boolean> => {
    const tag = pushPayload.tag ?? '';
    const suppressWhileActive = options?.suppressMobilePushWhileDesktopActive
      ?? ((await readSettings?.().catch(() => null))?.suppressMobilePushWhileDesktopActive === true);
    if (claim && !pushTags.isCurrent(tag, claim)) return false;
    const interactiveVisible = isAnyInteractiveClientVisible?.(suppressWhileActive) === true;
    const webOptions = suppressWhileActive ? { ...options, suppressMobilePushWhileDesktopActive: true } : options;
    const clear = pushTags.clearEntriesForPush(tag, !interactiveVisible);
    const payload = clear.length > 0 ? { ...pushPayload, clear } : pushPayload;
    const genericTitle = scenarioTitle ?? genericNotificationTitle(payload.data.type);
    if (claim) pushTags.recordDelivery(claim, !interactiveVisible);
    return Promise.all([
      Promise.resolve(sendPushToAllUiSessions?.(toWebPushPayload(claim ? { ...payload, data: { ...payload.data, nid: claim.nid } } : payload, genericTitle), webOptions)).catch((error) => {
        console.warn('[Push] web-push fanout failed:', (hasErrorMessage(error) ? error.message : undefined) ?? error);
      }),
      interactiveVisible
        ? Promise.resolve()
        : Promise.resolve(sendApnsToAllUiSessions?.(toApnsGenericPayload({ ...payload, phoneBody, scenarioTitle, nid: claim?.nid ?? payload.data.nid }, genericTitle), options)).catch((error) => {
            console.warn('[APNs] fanout failed:', (hasErrorMessage(error) ? error.message : undefined) ?? error);
          }),
    ]).then((sent) => sent.includes(true));
  };
};
