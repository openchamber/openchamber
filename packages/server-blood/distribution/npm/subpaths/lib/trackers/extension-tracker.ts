import { randomUUID } from 'node:crypto';
import {
  GUEST_REQUEST_TIMEOUT_MS, SOURCE_CONTROL_OUTBOUND_METHODS, TRACKER_PROVIDER_IDLE_MS, TRACKER_PROVIDER_LIVE_SUMMARIES_MAX,
  TRACKER_PROVIDER_PATH, TRACKER_PROVIDER_READ_TIMEOUT_MS, TRACKER_PROVIDER_RESPONSE_MAX, TRACKER_PROVIDER_WIRE_VERSION,
  isGuestApproved, isTrackerProviderWriteMethod, requestedGuestCapabilities, serviceProvides, trackerProviderTimeoutMs,
  type TrackerProviderHealth, type TrackerProviderInputs, type TrackerProviderMethod,
} from '@openchamber/sdk';
import { trackerProviderSchemasV1 as schemas } from '@openchamber/sdk/schemas';
import { binding } from '../../native.js';
import { GuestOAuthError } from '../guests/oauth.js';
import { proxyGuestServiceRequest, SERVICE_READY_TIMEOUT_MS } from '../guests/service.js';
import { hasProperties, isString } from '../shared/guards.js';
import { extensionProviderId, isProviderUsername } from '../source-control/provider-id.js';
import { TRACKER_ACCOUNTS_MAX, trackerAccountKey, trackerAccountKeySite } from './extension-accounts.js';
import { oauthTargetOf, trackerRedirectUri } from './extension-oauth.js';
import { createTrackerSites, currentTrackerAccount, normalizeTrackerInstance, trackerAccountOnSite } from './extension-sites.js';
import { routeError, TrackerRouteError } from './route-error.js';
import { buildSessionOpenUrl, buildSessionStatusComment, isPublicSessionOrigin, readSessionOrigin } from './session-origin.js';
import { createSessionStatusRuntime } from './session-status-runtime.js';
import type * as API from '../../../contracts/lib/trackers/extension-tracker.js';
import type { ExtensionTrackerOptions, ProviderData, TrackerGuest } from '../../../contracts/lib/trackers/extension-tracker.js';
import type { StoredTracker, StoredTrackerAccount, TrackerCredential } from './extension-accounts.js';
import type { TrackerContribution } from './extension-descriptor.js';
import type { TrackerOAuthTarget } from './extension-oauth.js';
import type { TrackerAuthStatus, TrackerMappingRequest, TrackerMappingView, TrackerSessionStatusInput, TrackerSessionStatusResult } from './tracker-contract.js';
export { normalizeTrackerInstance };
export type { ExtensionTrackerOptions, ProviderData, TrackerGuest };

type Tracker = ReturnType<typeof API.createExtensionTracker>;
type Accounts = ExtensionTrackerOptions['accounts'];
type Connection = Parameters<Accounts['connect']>[1];
type Mint = Parameters<ExtensionTrackerOptions['handles']['mint']>[0];
type Outbound = ReturnType<ExtensionTrackerOptions['handles']['mint']>['outbound'];
type Response = Awaited<ReturnType<typeof proxyGuestServiceRequest>>;
type Item = ProviderData['items.get']['item'];
type Verified = ProviderData['auth.verify']['account'];
type Format = TrackerContribution['auth']['token'] | null;
type ServiceAccount = { account: NonNullable<ProviderData['auth.status']['account']>; instance: string };
type Forward<K extends TrackerProviderMethod> = { instance: string | null; credential: Mint['credential'];
  account: { id: string; login: string | null } | null; input: TrackerProviderInputs[K]; serviceOwned?: boolean };
type Answer<K extends TrackerProviderMethod> = { data: ProviderData[K]; health: TrackerProviderHealth | null };
type Sender = { instance: string; send: <K extends TrackerProviderMethod>(method: K, input: TrackerProviderInputs[K]) => Promise<ProviderData[K]> };
type Target = { instance?: string | null; account?: string | null; write?: boolean };
type Service = { label: string; schemas: typeof schemas; refuse: typeof routeError };
type StatusKind = TrackerSessionStatusInput['kind'];
type SessionRecord = Awaited<ReturnType<Accounts['sessionRecord']>>;
type Plan = { skipped: string } | { destination: string | null; identifier: string; sessionOrigin: string; started: boolean; completed: boolean; failure: boolean };
type PlanTools = { label: string; identifierPattern: RegExp; siteArg: (instance: string | undefined) => string | null;
  readSessionOrigin: typeof readSessionOrigin; isPublicSessionOrigin: typeof isPublicSessionOrigin };

const sdk = { extensionProviderId, isGuestApproved, requestedGuestCapabilities, serviceProvides };
const eligible = binding<(guest: Parameters<typeof API.isTrackerGuest>[0], rules: typeof sdk) => boolean>('trackers.guest');
const unanswered = binding<<E>(label: string, error: E, refuse: typeof routeError) => Error>('trackers.unanswered');
const unavailable = binding<(label: string, detail: string, refuse: typeof routeError) => Error>('trackers.unavailable');
const unusable = binding<(service: Service, detail: string) => Error>('trackers.unusable');
const credentialOf = binding<(credential: TrackerCredential, format: Format) => NonNullable<Mint['credential']>>('trackers.credential');
const answer = binding<<K extends TrackerProviderMethod>(service: Service, method: K, response: Response, outbound: Outbound, serviceOwned: boolean) => Answer<K>>('trackers.answer');
const connectFailure = binding<<E>(error: E, label: string, refuse: typeof routeError) => E | TrackerRouteError>('trackers.connectFailure');
const requireRoom = binding<(stored: StoredTracker | null, reconnect: string | null, max: number, refuse: typeof routeError) => void>('trackers.room');
const readToken = binding<<T>(service: Service, token: T, username: string | undefined, format: Format, valid: typeof isProviderUsername) =>
  Extract<TrackerCredential, { kind: 'token' }>>('trackers.token');
const verifiedAccount = binding<(account: Verified, login?: string | null) => Connection['account']>('trackers.verified');
const statusOf = binding<(stored: StoredTracker | null, instances: TrackerContribution['instances'], redirect: string | null, service: ServiceAccount | null) => TrackerAuthStatus>('trackers.status');
const itemView = binding<(item: Item, provider: string, instance: string) => object | null>('trackers.item');
const page = binding<(data: ProviderData['items.list'] | { item: Item }, provider: string, instance: string) => Awaited<ReturnType<Tracker['list']>>>('trackers.page');
const mappingView = binding<(containers: ProviderData['containers.list']['containers'], mapping: Awaited<ReturnType<Accounts['mapping']>>) =>
  { connected: true; defaultProjectPath: string | null; containers: TrackerMappingView['containers'] }>('trackers.mappingView');
const mappingInput = binding<(input: TrackerMappingRequest) => NonNullable<StoredTracker['mapping']>>('trackers.mappingInput');
const readComment = binding<(identifier: string, body: string, pattern: RegExp, label: string) => TrackerProviderInputs['comments.create']>('trackers.comment');
const readPost = binding<(input: TrackerSessionStatusInput) => { kind: StatusKind; sessionId: string }>('trackers.post');
const planPost = binding<(input: TrackerSessionStatusInput, kind: StatusKind, existing: SessionRecord, current: string | null, tools: PlanTools) => Plan>('trackers.postPlan');
const sameTarget = binding<(a: TrackerOAuthTarget, b: TrackerOAuthTarget) => boolean>('trackers.sameTarget');
const reason = <E>(error: E) => hasProperties(error) ? error.message ?? error : error;

export const isTrackerGuest = (guest: Parameters<typeof API.isTrackerGuest>[0]): guest is TrackerGuest => eligible(guest, sdk);
export const TRACKER_READ_BACKSTOP_MS = GUEST_REQUEST_TIMEOUT_MS * 2 + SERVICE_READY_TIMEOUT_MS + TRACKER_PROVIDER_READ_TIMEOUT_MS * 2 + 5000;

export const createExtensionTracker: typeof API.createExtensionTracker = ({
  descriptor, guest, contribution, currentGuest, reconcile, accounts, handles, oauth, persistPath, proxy = proxyGuestServiceRequest,
  healthChanged, now = Date.now, createId = randomUUID, warn = (...args) => console.warn(...args),
}) => {
  const { id } = descriptor;
  const { label, instances, auth } = contribution;
  const { token: tokenAuth = null, oauth: oauthAuth = null, login: serviceLogin = null } = auth;
  const fixedOrigin = instances.kind === 'fixed' ? instances.origin : null;
  const sites = createTrackerSites({ descriptor, contribution, label });
  const { siteArg, matchUrl, identifierPattern, directIdentifierOf } = sites;
  const service: Service = { label, schemas, refuse: routeError };
  const planTools: PlanTools = { label, identifierPattern, siteArg, readSessionOrigin, isPublicSessionOrigin };
  let disposed = false;

  function requireLive() {
    if (disposed) throw routeError(404, 'UNKNOWN_TRACKER', `${label} is no longer available`);
  }
  function refresh(report = false) {
    void Promise.resolve().then(reconcile).catch(error => {
      if (report) warn('[trackers] Failed to withdraw an extension tracker:', reason(error));
    });
  }
  async function withinBudget<T>(work: Promise<T>) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(routeError(504, 'TRACKER_TIMEOUT', `${label} did not answer in time.`)), TRACKER_READ_BACKSTOP_MS);
    });
    try { return await Promise.race([work, late]); } finally { clearTimeout(timer); }
  }
  async function eligibleGuest() {
    let current;
    try { current = await currentGuest(guest.id); }
    catch (error) { throw unavailable(label, `the extension catalog could not be read: ${reason(error)}`, routeError); }
    if (isTrackerGuest(current)) return current;
    refresh(true);
    throw unavailable(label, 'the extension may no longer serve this tracker', routeError);
  }
  async function forward<K extends TrackerProviderMethod>(method: K, { instance, credential, account, input, serviceOwned = false }: Forward<K>) {
    const { capabilityGrants: granted } = await eligibleGuest();
    const timeoutMs = trackerProviderTimeoutMs(method);
    const writes = isTrackerProviderWriteMethod(method) ? SOURCE_CONTROL_OUTBOUND_METHODS : ['GET'];
    const grant = handles.mint({ guestId: guest.id, origin: instance, credential, deadline: now() + timeoutMs, methods: serviceOwned ? [] : writes });
    try {
      let response;
      try {
        response = await proxy({
          guestId: guest.id, guestName: guest.name, packageRoot: guest.packageRoot, service: guest.service, granted, persistPath,
          method: 'POST', path: TRACKER_PROVIDER_PATH, timeoutMs, responseMax: TRACKER_PROVIDER_RESPONSE_MAX, idleStopMs: TRACKER_PROVIDER_IDLE_MS,
          body: JSON.stringify({ v: TRACKER_PROVIDER_WIRE_VERSION, requestId: createId(), method, provider: id,
            session: { instance, handle: grant.handle, account }, input }),
        });
      } catch (error) { throw unanswered(label, error, routeError); }
      return answer(service, method, response, grant.outbound, serviceOwned);
    } finally { grant.revoke(); }
  }
  async function renewed(account: StoredTrackerAccount): Promise<StoredTrackerAccount | null> {
    const { credential } = account;
    if (credential.kind !== 'oauth' || !credential.refreshToken || credential.expiresAt === null || credential.expiresAt - now() > 60000) return account;
    const { target, refreshToken } = credential;
    const client = await accounts.readClient(id, target);
    if (!client) return account;
    let tokens;
    try { tokens = await oauth.refresh({ tokenUrl: target.tokenUrl, refreshToken, client }); }
    catch (error) {
      warn(`[trackers] ${id}: the access token could not be renewed: ${reason(error)}`);
      return account;
    }
    const next: TrackerCredential = { kind: 'oauth', accessToken: tokens.accessToken, refreshToken: tokens.refreshToken ?? refreshToken, expiresAt: tokens.expiresAt, target };
    const revision = await accounts.updateCredential(id, account.key, next, account.revision);
    if (revision) return { ...account, revision, credential: next };
    const latest = await accounts.read(id);
    return latest?.accounts.find(row => row.key === account.key && row.status === 'valid') ?? null;
  }
  async function serviceAccount(): Promise<ServiceAccount | null> {
    if (!serviceLogin) return null;
    const { data } = await forward('auth.status', { instance: fixedOrigin, credential: null, account: null, input: {}, serviceOwned: true });
    if (!data.account) return null;
    const answered = data.instance === undefined ? null : normalizeTrackerInstance(data.instance);
    const instance = fixedOrigin ?? answered;
    if (!instance || (data.instance !== undefined && answered !== instance)) throw unusable(service, 'auth.status names no server it can use');
    requireLive();
    const pinned = await accounts.pinServer(id, instance);
    if (pinned.changed) refresh();
    return pinned.instance === instance ? { account: data.account, instance } : null;
  }
  function accountSender(account: StoredTrackerAccount): Sender {
    const { key, revision, instance, providerId, login, credential } = account;
    return { instance, async send(method, input) {
      try {
        const { data, health } = await forward(method, { instance, credential: credentialOf(credential, tokenAuth), account: { id: providerId, login }, input });
        const report = health && await accounts.setHealth(id, key, health, revision).catch(error => {
          warn(`[trackers] ${id}: the account's health report could not be kept: ${reason(error)}`);
          return null;
        });
        if (report?.changed) healthChanged?.();
        return data;
      } catch (error) {
        if (hasProperties(error) && error.kind === 'invalid-token' && await accounts.markInvalid(id, key, 'unauthorized', revision).catch(() => false)) {
          warn(`[trackers] ${id}: the server refused the account's credential; connect it again in Settings → Integrations`);
        }
        throw error;
      }
    } };
  }
  async function resolveSender({ instance = null, account: expected = null, write = false }: Target): Promise<Sender | null> {
    const check = (key: string) => {
      if (expected === null || key === expected) return;
      const [name, retry] = write ? ['write', 'Write'] : ['read', 'Read'];
      throw routeError(409, 'ACCOUNT_MISMATCH', `The tracker account changed while this ${name} was in flight. ${retry} again.`);
    };
    requireLive();
    const stored = await accounts.read(id);
    const current = trackerAccountOnSite(stored, instance);
    const account = current && await renewed(current);
    if (account) {
      check(account.key);
      return accountSender(account);
    }
    const own = await serviceAccount();
    if (own) {
      check(own.account.id);
      const { id: user, login } = own.account;
      return { instance: own.instance, send: async (method, input) => (await forward(method, {
        instance: own.instance, credential: null, account: { id: user, login }, input, serviceOwned: true,
      })).data };
    }
    if (instance && currentTrackerAccount(stored)) throw notConnectedOn(instance);
    return null;
  }
  const notConnectedOn = (instance: string) =>
    routeError(409, 'INSTANCE_NOT_CONNECTED', `${label} has no usable account on ${instance}; connect one on that server first.`);
  async function senderOn(target: Target) {
    const sender = await resolveSender(target);
    if (sender && target.instance && sender.instance !== target.instance) throw notConnectedOn(target.instance);
    return sender;
  }
  async function ask<K extends TrackerProviderMethod>(method: K, input: TrackerProviderInputs[K], target: Target = {}) {
    const sender = await senderOn({ write: isTrackerProviderWriteMethod(method), ...target });
    return sender && { data: await sender.send(method, input), site: sender.instance };
  }
  async function relay<K extends TrackerProviderMethod>(method: K, input: TrackerProviderInputs[K], target?: Target) {
    const served = await ask(method, input, target);
    return served ? { connected: true as const, ...served.data } : { connected: false as const };
  }

  async function status({ origin }: { origin?: string | null } = {}) {
    const stored = await accounts.read(id);
    const redirect = oauthAuth && origin ? trackerRedirectUri(origin, id) : null;
    return statusOf(stored, instances, redirect, currentTrackerAccount(stored) ? null : await serviceAccount());
  }
  async function hadWarning(key: string) {
    const view = await accounts.publicView(id).catch(() => null);
    return !!view?.accounts.find(row => row.id === key)?.health;
  }
  function requireSame(account: Verified, instance: string, reconnect: string | null) {
    if (reconnect !== null && trackerAccountKey(instance, account.id) !== reconnect) {
      throw routeError(409, 'ACCOUNT_MISMATCH', `${label} signed in a different account than the one being reconnected. Sign in as that account and try again.`);
    }
  }
  async function verify(instance: string, credential: TrackerCredential) {
    return (await forward('auth.verify', { instance, credential: credentialOf(credential, tokenAuth), account: null, input: {} })).data.account;
  }
  async function save(instance: string, account: Connection['account'], credential: TrackerCredential, reconnect: string | null, connection: symbol, superseded: string) {
    const warned = await hadWarning(trackerAccountKey(instance, account.providerId));
    const view = await accounts.connect(id, { instance, account, credential, ...(reconnect !== null && { replaces: reconnect }) }, connection);
    if (!view) throw routeError(409, 'CONNECT_SUPERSEDED', superseded);
    if (warned) healthChanged?.();
    return view;
  }

  const signIn: Tracker['auth'] = Object.freeze({
    status,
    async start({ callbackOrigin, instance, accountId }: Parameters<Tracker['auth']['start']>[0] = {}) {
      requireLive();
      if (!oauthAuth) throw routeError(404, 'UNSUPPORTED', `${label} does not sign in through the browser`);
      if (!callbackOrigin) throw routeError(400, 'ORIGIN_REQUIRED', 'The sign-in needs the address this OpenChamber is opened at.');
      const reconnect = accountId?.trim() || null;
      const stored = await accounts.read(id);
      requireRoom(stored, reconnect, TRACKER_ACCOUNTS_MAX, routeError);
      const origin: string = sites.reconnectInstance(stored, reconnect, instance) ?? sites.oauthInstanceFor(stored, instance);
      const target = oauthTargetOf(oauthAuth, origin);
      const client = await accounts.readClient(id, target);
      if (!client) throw routeError(400, 'CLIENT_MISSING', 'Save the client id first.');
      return oauth.start({ providerId: id, instance: origin, client, target, scopes: oauthAuth.scopes ?? [], redirectUri: trackerRedirectUri(callbackOrigin, id),
        connection: accounts.beginConnect(id), attempt: createId(), accountId: reconnect });
    },
    cancel({ attempt }: { attempt: string }) {
      requireLive();
      const connection = oauth.cancel({ providerId: id, attempt });
      if (connection) accounts.cancelConnect(id, connection);
      return { cancelled: !!connection };
    },
    async disconnect() {
      requireLive();
      const stored = await accounts.read(id);
      const target = currentTrackerAccount(stored) ?? stored?.accounts[0];
      oauth.dropProvider(id);
      accounts.cancelConnect(id);
      if (!target) return { removed: false };
      const removed = await accounts.removeAccount(id, target.key, { keepServer: serviceLogin !== null });
      refresh();
      return { removed };
    },
    async activate(accountId: string) {
      requireLive();
      const warned = await hadWarning(accountId);
      if (!await accounts.activate(id, accountId)) return null;
      if (warned) healthChanged?.();
      return status();
    },
    async connectToken({ instance, token, username, accountId }: Parameters<Tracker['auth']['connectToken']>[0]) {
      requireLive();
      if (!tokenAuth) throw routeError(404, 'UNSUPPORTED', `${label} does not sign in with a token`);
      const credential = readToken(service, token, username, tokenAuth, isProviderUsername);
      const reconnect = accountId?.trim() || null;
      const stored = await accounts.read(id);
      requireRoom(stored, reconnect, TRACKER_ACCOUNTS_MAX, routeError);
      const origin: string = sites.reconnectInstance(stored, reconnect, instance) ?? sites.accountInstanceFor(stored, instance);
      const connection = accounts.beginConnect(id);
      let account;
      try {
        const { data } = await forward('auth.probe', { instance: origin, credential: null, account: null, input: {} });
        if (!data.supported) throw routeError(400, 'UNSUPPORTED_INSTANCE', data.message || `${origin} is not a server ${label} can work with.`);
        account = await verify(origin, credential);
        requireSame(account, origin, reconnect);
      } catch (error) {
        accounts.cancelConnect(id, connection);
        throw connectFailure(error, label, routeError);
      }
      const view = await save(origin, verifiedAccount(account, tokenAuth.scheme === 'basic' ? credential.login : undefined), credential, reconnect, connection,
        'A newer account action replaced this connection.');
      refresh();
      return view;
    },
    async setOAuthClient({ instance, clientId, clientSecret }: Parameters<Tracker['auth']['setOAuthClient']>[0]) {
      requireLive();
      if (!oauthAuth) throw routeError(404, 'UNSUPPORTED', `${label} does not sign in through the browser`);
      const trim = <T>(value: T) => isString(value) ? value.trim() : '';
      const client = trim(clientId);
      if (!client) throw routeError(400, 'CLIENT_MISSING', 'Client id is missing.');
      const stored = await accounts.read(id);
      requireLive();
      const origin: string = sites.oauthInstanceFor(stored, instance);
      const view = await accounts.setClient(id, { instance: origin, clientId: client, clientSecret: trim(clientSecret), target: oauthTargetOf(oauthAuth, origin) });
      refresh();
      return view;
    },
    async completeAuthorization({ code, state, error, errorDescription }: Parameters<Tracker['auth']['completeAuthorization']>[0]) {
      requireLive();
      const pending = oauth.take({ providerId: id, state });
      if (!pending) throw routeError(400, 'STATE_MISMATCH', 'Authorization state was missing or expired.');
      const { instance, target, connection, accountId } = pending;
      const abandon = <E>(failure: E) => {
        accounts.cancelConnect(id, connection);
        return failure;
      };
      if (error) throw abandon(routeError(400, 'OAUTH_DENIED', errorDescription || error));
      if (!oauthAuth || !sameTarget(oauthTargetOf(oauthAuth, instance), target)) {
        throw abandon(routeError(400, 'TARGET_CHANGED', 'The extension changed its endpoints while you were signing in. Review it in Settings → Extensions and connect again.'));
      }
      if (!code) throw routeError(400, 'CODE_MISSING', 'The authorization code is missing.');
      let tokens;
      try { tokens = await oauth.exchange(pending, code); }
      catch (failure) { throw failure instanceof GuestOAuthError ? routeError(400, failure.code, failure.message) : failure; }
      const { accessToken, refreshToken = null, expiresAt = null } = tokens;
      const credential: TrackerCredential = { kind: 'oauth', accessToken, refreshToken, expiresAt, target };
      let account;
      try { account = await verify(instance, credential); }
      catch (failure) { throw connectFailure(failure, label, routeError); }
      try { requireSame(account, instance, accountId); } catch (mismatch) { throw abandon(mismatch); }
      const view = await save(instance, verifiedAccount(account), credential, accountId, connection,
        'This sign-in was cancelled or replaced by a newer account action.');
      refresh();
      return view;
    },
  });

  async function list({ query, cursor, state, people, priority, containerId, savedFilter, account = null, instance }: NonNullable<Parameters<Tracker['list']>[0]> = {}) {
    const site = siteArg(instance);
    const direct = directIdentifierOf(query, site);
    const missing = { item: null };
    if (direct?.linked) {
      const same = account !== null && (trackerAccountKeySite(account) ?? direct.instance) === direct.instance;
      const sender = await resolveSender({ instance: direct.instance, account: same ? account : null });
      if (!sender) return { connected: false as const };
      const data = sender.instance === direct.instance ? await sender.send('items.get', { id: direct.identifier }) : missing;
      return page(data, id, sender.instance);
    }
    const sender = await senderOn({ instance: site, account });
    if (!sender) return { connected: false as const };
    if (direct) {
      const data = await sender.send('items.get', { id: direct.identifier });
      if (data.item || site) return page(data, id, sender.instance);
    }
    const input: TrackerProviderInputs['items.list'] = {
      ...(query !== undefined && { query }), ...(cursor !== undefined && { cursor }),
      state: state ?? 'open', people: people ?? 'any', priority: priority ?? 'all', containerId: containerId ?? null, ...(savedFilter && { savedFilter }),
    };
    return page(await sender.send('items.list', input), id, sender.instance);
  }
  async function get(itemId: string, instance?: string | null) {
    const site = siteArg(instance);
    const direct = directIdentifierOf(itemId, site);
    const target = direct?.linked ? direct : { identifier: itemId, instance: site };
    const served = await ask('items.get', { id: target.identifier }, { instance: target.instance });
    return served ? { connected: true as const, item: itemView(served.data.item, id, served.site) } : { connected: false as const };
  }
  async function mapped() {
    const served = await ask('containers.list', {});
    return served ? mappingView(served.data.containers, await accounts.mapping(id)) : { connected: false };
  }

  const inflight = new Map<string, Promise<TrackerSessionStatusResult>>();
  async function postOnce(input: TrackerSessionStatusInput): Promise<TrackerSessionStatusResult> {
    const skip = (skipped: string) => ({ connected: true as const, posted: false, skipped });
    const { kind, sessionId } = readPost(input);
    const current = currentTrackerAccount(await accounts.read(id));
    if (!serviceLogin && !current) return { connected: false };
    if (!(await accounts.preferences(id)).sessionComments) return skip('disabled');
    const plan = planPost(input, kind, await accounts.sessionRecord(id, sessionId), current?.instance ?? null, planTools);
    if ('skipped' in plan) return skip(plan.skipped);
    const { destination, ...record } = plan;
    const { identifier, sessionOrigin } = record;
    let sender;
    try { sender = await resolveSender({ instance: destination, write: true }); }
    catch (error) {
      if (error instanceof TrackerRouteError && error.code === 'INSTANCE_NOT_CONNECTED') return skip('account-not-connected');
      throw error;
    }
    if (!sender) return { connected: false };
    const { instance } = sender;
    if (destination !== null && instance !== destination) return skip('other-server');
    const body = buildSessionStatusComment({ kind, sessionUrl: buildSessionOpenUrl(sessionId, sessionOrigin) });
    const { comment } = await sender.send('comments.create', { identifier, body });
    if (!comment) return skip('issue-not-found');
    if (!disposed) await accounts.writeSessionRecord(id, sessionId, { instance, ...record });
    return { connected: true, posted: true, commentId: comment.id };
  }
  function post(input: TrackerSessionStatusInput) {
    const key = `${String(input?.sessionId ?? '')}:${String(input?.kind ?? '')}`;
    const pending = inflight.get(key) ?? postOnce(input).finally(() => inflight.delete(key));
    inflight.set(key, pending);
    return pending;
  }

  return Object.freeze<Tracker>({
    auth: signIn,
    list: options => withinBudget(list(options)),
    get: (itemId, instance) => withinBudget(get(itemId, instance)),
    states: async (containerId, instance) => relay('states.list', { containerId }, { instance: siteArg(instance) }),
    filters: async ({ account = null } = {}) => relay('filters.list', {}, { account }),
    async updateState({ id: itemId, stateId, instance }) {
      const served = await ask('items.updateState', { id: itemId, stateId }, { instance: siteArg(instance) });
      return served ? { connected: true, item: itemView(served.data.item, id, served.site) } : { connected: false };
    },
    comments: Object.freeze<Tracker['comments']>({
      async create({ identifier, body, account = null, instance }) {
        const input = readComment(identifier, body, identifierPattern, label);
        const served = await ask('comments.create', input, { account, instance: siteArg(instance) });
        return served ? { connected: true, comment: served.data.comment } : { connected: false };
      },
    }),
    async liveSummaries(identifiers, instance) {
      let site = siteArg(instance);
      const items: ProviderData['items.liveSummaries']['items'] = [];
      for (let from = 0; from < identifiers.length; from += TRACKER_PROVIDER_LIVE_SUMMARIES_MAX) {
        const served = await ask('items.liveSummaries', { identifiers: identifiers.slice(from, from + TRACKER_PROVIDER_LIVE_SUMMARIES_MAX) }, { instance: site });
        if (!served) return { connected: false };
        site = served.site;
        items.push(...served.data.items);
      }
      return { connected: true, items };
    },
    matchUrl,
    mapping: Object.freeze<Tracker['mapping']>({
      get: mapped,
      async set(input) {
        requireLive();
        const mapping = mappingInput(input);
        if (!currentTrackerAccount(await accounts.read(id)) && !await serviceAccount()) return { connected: false };
        await accounts.setMapping(id, mapping);
        return mapped();
      },
    }),
    preferences: Object.freeze<Tracker['preferences']>({
      get: () => accounts.preferences(id),
      set({ sessionComments }) {
        requireLive();
        return accounts.setPreferences(id, { sessionComments });
      },
    }),
    sessionStatus: Object.freeze<Tracker['sessionStatus']>({
      post, createRuntime: () => createSessionStatusRuntime({ label: id, warn, post }),
    }),
    dispose() {
      disposed = true;
      accounts.cancelConnect(id);
      oauth.dropProvider(id);
    },
  });
};
