import { randomUUID } from 'node:crypto';
import {
  NOTIFICATIONS_PROVIDER_IDLE_MS, NOTIFICATIONS_PROVIDER_PATH, NOTIFICATIONS_PROVIDER_RESPONSE_MAX,
  NOTIFICATIONS_PROVIDER_WIRE_VERSION, SOURCE_CONTROL_OUTBOUND_METHODS, isGuestApproved, notificationProviderIdOf,
  notificationsProviderTimeoutMs, requestedGuestCapabilities, serviceProvides, toPublicNotifications,
  type NotificationsProviderAccount, type NotificationsProviderMethod, type NotificationsContribution,
} from '@openchamber/sdk';
import { notificationsProviderSchemasV1 as schemas } from '@openchamber/sdk/schemas';
import { binding } from '../../native.js';
import { isEnterpriseMode } from '../enterprise-mode.js';
import { isProviderUsername } from '../source-control/provider-id.js';
import { genericNotificationTitle } from './message.js';
import { hasErrorProperties, isNumber, isString } from './inputs.js';
import type * as API from '../../../contracts/lib/notifications/extension-channels.js';
import type { StoredNotificationChannel } from '../../../contracts/lib/notifications/channel-accounts.js';
import type { OutboundAttempt, OutboundCredential } from '../../../contracts/lib/source-control/outbound-handles.js';
import type { NotificationFailure } from '../../../contracts/lib/notifications/inputs.js';

type Guest = API.NotificationChannelGuest;
type Payload = API.ExtensionNotificationDelivery['notification'];
type Job = { pending: number; controller: AbortController; tail: Promise<unknown> };
type Failure = NotificationFailure & { kind?: unknown };
type Reply = { 'auth.probe': API.ChannelProbeData; 'auth.verify': API.ChannelAccountData; notify: API.ChannelNotifyData };
type Session = { instance: string; credential: OutboundCredential | null; account: NotificationsProviderAccount | null };
const originOf = binding<(url: URL) => string | null>('account.providerOrigin');
const classify = binding<(code: Failure['code'], attempts?: OutboundAttempt[]) =>
  'inactive' | 'unavailable' | 'invalid-token' | 'provider-error' | 'malformed'>('account.providerFailure');
const eligibility = binding<(stored: StoredNotificationChannel | null, instances: NotificationsContribution['instances']) =>
  'changed' | 'skip' | 'valid'>('account.providerAccount');
const payload = binding<(value: Payload, restricted: boolean, title: typeof genericNotificationTitle) => Payload>('account.providerPayload');
const reserve = binding<(job: Job, enqueue: boolean) => boolean>('account.providerQueue');
const failureOf = (value: Parameters<typeof hasErrorProperties>[0]): Failure | undefined => hasErrorProperties(value) ? value : undefined;
const routeError = (status: number, code: Failure['code'], message: Failure['message']) =>
  Object.assign(new Error(message === undefined ? undefined : String(message)), { status, code });
function callError(message: string, status?: number | undefined, code?: Failure['code'], kind = 'provider-error') {
  const error: Error & Failure = new Error(message);
  if (status !== undefined) error.status = status;
  if (code !== undefined) error.code = code;
  error.kind = kind;
  return error;
}
const cancelled = () => callError('The channel is no longer active.', undefined, 'CANCELLED', 'unavailable');
function connectFailure({ kind, status, code, message }: Failure, label: string) {
  if (kind === 'invalid-token') return routeError(401, 'TOKEN_REFUSED', `${label} refused this token.`);
  if (kind === 'unavailable') return routeError(503, 'CHANNEL_UNAVAILABLE', message);
  if (kind === 'malformed') return routeError(502, code, message);
  return routeError(isNumber(status) && Number.isInteger(status) && status >= 400 && status <= 599 ? status : 400,
    code ?? 'CONNECT_FAILED', message);
}
function credentialFor({ token: { header, scheme } }: NotificationsContribution, token: string, login: string | null) {
  return scheme === 'basic' ? { token, header, scheme, login } : { token, header, scheme };
}
export const isNotificationChannelGuest: typeof API.isNotificationChannelGuest = (guest): guest is Guest => {
  if (!guest || guest.enabled === false || !serviceProvides(guest.service, 'notifications') || !guest.notifications) return false;
  const granted = Array.isArray(guest.capabilityGrants) ? guest.capabilityGrants : [];
  return granted.includes('service') && isGuestApproved({ requested: requestedGuestCapabilities(guest), granted });
};
export const normalizeChannelInstance: typeof API.normalizeChannelInstance = value => {
  if (!isString(value) || !URL.canParse(value.trim())) return null;
  return originOf(new URL(value.trim()));
};
export const createExtensionNotificationChannels: typeof API.createExtensionNotificationChannels = ({
  listGuests, proxyServiceRequest, persistPath, accounts, handles, isAnyUiVisible = () => false,
  now = Date.now, createId = () => randomUUID(), warn = (...args) => console.warn(...args),
}) => {
  const guests = new Map<string, Guest>();
  const jobs = new Map<string, Job>();
  const warnings = new Map<string, number>();
  let queue = Promise.resolve();
  function cancel(id: string) {
    jobs.get(id)?.controller.abort();
    jobs.delete(id);
    accounts.cancelConnect(id);
  }
  function ordered<T>(id: string, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const job: Job = jobs.get(id) ?? { pending: 0, controller: new AbortController(), tail: Promise.resolve() };
    jobs.set(id, job);
    if (!reserve(job, true)) return Promise.reject(callError('The channel queue is full.', 503, 'CHANNEL_BUSY'));
    const result = job.tail.then(() => {
      if (job.controller.signal.aborted || !guests.has(id)) throw cancelled();
      return run(job.controller.signal);
    }).finally(() => { reserve(job, false); });
    job.tail = result.catch(() => undefined);
    return result;
  }
  function warnOnce(id: string, message: string) {
    if (now() - (warnings.get(id) ?? 0) < 60000) return;
    warnings.set(id, now());
    warn(`[notifications] ${id}: ${message}`);
  }
  function channel(id: string) {
    const guest = guests.get(id);
    if (!guest) throw routeError(404, 'CHANNEL_UNKNOWN', 'This notification channel is not available: the extension is paused, removed, or not approved.');
    return guest;
  }
  async function refresh() {
    let entries;
    try { entries = await listGuests(); }
    catch (error) {
      warn('[notifications] the extension catalog could not be read:', failureOf(error)?.message ?? error);
      return;
    }
    const next = new Map<string, Guest>();
    for (const guest of Array.isArray(entries) ? entries : []) {
      if (isNotificationChannelGuest(guest)) next.set(notificationProviderIdOf(guest.id), guest);
    }
    for (const [id, guest] of guests) {
      if (next.has(id)) continue;
      cancel(id);
      handles.revokeGuest(guest.id);
    }
    guests.clear();
    for (const [id, guest] of next) guests.set(id, guest);
    for (const [id, guest] of guests) {
      let stored;
      try { stored = await accounts.read(id); }
      catch { continue; }
      if (stored && eligibility(stored, guest.notifications.instances) === 'changed') {
        await accounts.markInvalid(id, 'instance-changed', stored).catch(() => undefined);
      }
    }
  }
  function reconcile() {
    queue = queue.then(refresh, refresh);
    return queue;
  }
  function forward<M extends NotificationsProviderMethod>(provider: string, guest: Guest, method: M, session: Session,
    signal: AbortSignal, notification?: Payload): Promise<Reply[M]>;
  async function forward(provider: string, guest: Guest, method: NotificationsProviderMethod, session: Session,
    signal: AbortSignal, notification?: Payload) {
    if (signal.aborted) throw cancelled();
    const timeoutMs = notificationsProviderTimeoutMs(method);
    const { instance, credential, account } = session;
    const grant = handles.mint({ guestId: guest.id, origin: instance, credential, deadline: now() + timeoutMs, methods: SOURCE_CONTROL_OUTBOUND_METHODS });
    try {
      let result;
      try {
        result = await proxyServiceRequest({
          guestId: guest.id, guestName: guest.name, packageRoot: guest.packageRoot, service: guest.service,
          granted: guest.capabilityGrants, persistPath, method: 'POST', path: NOTIFICATIONS_PROVIDER_PATH,
          body: JSON.stringify({
            v: NOTIFICATIONS_PROVIDER_WIRE_VERSION, requestId: createId(), method, provider,
            session: { instance, handle: grant.handle, account }, input: notification ? { notification } : {},
          }),
          timeoutMs, responseMax: NOTIFICATIONS_PROVIDER_RESPONSE_MAX, idleStopMs: NOTIFICATIONS_PROVIDER_IDLE_MS, signal,
        });
      } catch (error) {
        const failure = failureOf(error);
        const code = failure?.code;
        throw callError(`${guest.name} could not answer (${code ?? 'error'}): ${failure?.message ?? error}`,
          503, code, classify(code) === 'provider-error' ? 'provider-error' : 'unavailable');
      }
      const malformed = (detail: string) => callError(`${guest.name} answered something OpenChamber cannot use: ${detail}`,
        502, 'MALFORMED_PROVIDER_RESPONSE', 'malformed');
      if (result.status !== 200) throw malformed(`HTTP ${result.status}`);
      let envelope;
      try { envelope = schemas.envelope.safeParse(JSON.parse(result.body)); }
      catch { throw malformed('not JSON'); }
      if (!envelope.success) throw malformed('not a notifications answer');
      if (!envelope.data.ok) {
        const { message, status, code } = envelope.data.error;
        if (status !== 401) throw callError(message, status, code);
        const kind = classify(code, grant.outbound);
        if (kind === 'malformed') throw malformed('a 401 the server did not give');
        throw callError(message, status, code, kind);
      }
      const value = schemas.data[method].safeParse(envelope.data.data);
      if (!value.success) throw malformed(`${method} does not match its schema`);
      return value.data;
    } finally { grant.revoke(); }
  }
  async function notify(id: string, guest: Guest, { notification, requireHidden }: API.ExtensionNotificationDelivery, signal: AbortSignal) {
    if (requireHidden && isAnyUiVisible() === true) return;
    let stored;
    try { stored = await accounts.read(id); }
    catch (error) {
      warnOnce(id, `its account could not be read: ${failureOf(error)?.message ?? error}`);
      return;
    }
    if (!stored || eligibility(stored, guest.notifications.instances) !== 'valid' || !stored.instance) return;
    const { account, instance } = stored;
    try {
      await forward(id, guest, 'notify', {
        instance, credential: credentialFor(guest.notifications, account.token, account.login),
        account: { id: account.id, login: account.login },
      }, signal, payload(notification, isEnterpriseMode(), genericNotificationTitle));
    } catch (error) {
      const failure = failureOf(error);
      if (classify(failure?.code) === 'inactive') { void reconcile(); return; }
      if (failure?.kind !== 'invalid-token') throw error;
      if (await accounts.markInvalid(id, 'unauthorized', stored).catch(() => false)) {
        warnOnce(id, "its server refused the account's token; reconnect it in Settings → Integrations");
      }
    }
  }
  const api: ReturnType<typeof API.createExtensionNotificationChannels> = {
    reconcile,
    async deactivated({ guestId, removed = false }) {
      const id = notificationProviderIdOf(guestId);
      guests.delete(id);
      cancel(id);
      handles.revokeGuest(guestId);
      await reconcile();
      if (removed) await accounts.remove(id);
    },
    async connect({ providerId, token, username, instance }) {
      const guest = channel(providerId);
      const config = guest.notifications;
      const secret = isString(token) ? token.trim() : '';
      if (!secret) throw routeError(400, 'TOKEN_REQUIRED', 'A token is required.');
      const login = isString(username) && username.trim() || null;
      const basic = config.token.scheme === 'basic';
      if (basic && !login) throw routeError(400, 'USERNAME_REQUIRED', `${config.label} signs in with a username; enter it beside the token.`);
      if (login && !isProviderUsername(login)) throw routeError(400, 'USERNAME_INVALID', `${config.label} cannot sign in with this username: use Latin letters, digits and punctuation other than ":".`);
      const origin = config.instances.kind === 'fixed' ? config.instances.origin : normalizeChannelInstance(instance);
      if (!origin) {
        const example = config.instances.kind !== 'fixed' && config.instances.placeholder || 'https://example.org';
        throw routeError(400, 'INSTANCE_REQUIRED', `Enter the server address as an https origin, like ${example}.`);
      }
      const connection = accounts.beginConnect(providerId);
      let verified;
      try {
        const probe = await ordered(providerId, signal => forward(providerId, guest, 'auth.probe',
          { instance: origin, credential: null, account: null }, signal));
        if (!probe.supported) throw routeError(400, 'UNSUPPORTED_INSTANCE', probe.message || `${origin} is not a server ${config.label} can deliver to.`);
        verified = await ordered(providerId, signal => forward(providerId, guest, 'auth.verify',
          { instance: origin, credential: credentialFor(config, secret, login), account: null }, signal));
      } catch (error) {
        const failure = failureOf(error);
        throw failure?.kind ? connectFailure(failure, config.label) : error;
      }
      const account = { id: verified.account.id, login: basic ? login : verified.account.login };
      if (verified.account.name) Object.assign(account, { name: verified.account.name });
      const view = await accounts.set(providerId, { instance: origin, token: secret, account }, connection);
      if (!view) throw routeError(409, 'CONNECT_SUPERSEDED', 'A newer account action replaced this connection.');
      return view;
    },
    async disconnect({ providerId }) {
      channel(providerId);
      return { removed: await accounts.remove(providerId) };
    },
    async list() {
      const views = await accounts.list();
      return [...guests].map(([providerId, guest]) => ({
        providerId, guestId: guest.id, name: guest.name, channel: toPublicNotifications(guest.notifications), account: views[providerId] ?? null,
      }));
    },
    async deliver(input) {
      if (!guests.size || (input.requireHidden && isAnyUiVisible() === true)) return;
      await Promise.all([...guests].map(([id, guest]) => ordered(id, signal => notify(id, guest, input, signal)).catch(error => {
        const failure = failureOf(error);
        if (classify(failure?.code) !== 'inactive') warnOnce(id, `delivery failed (${failure?.code ?? 'error'}): ${failure?.message}`);
      })));
    },
  };
  return Object.freeze(api);
};
