import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import {
  SOURCE_CONTROL_OUTBOUND_METHODS, SOURCE_CONTROL_PROVIDER_IDLE_MS, SOURCE_CONTROL_PROVIDER_PATH,
  SOURCE_CONTROL_PROVIDER_RESPONSE_MAX, SOURCE_CONTROL_PROVIDER_WIRE_VERSION, sourceControlProviderTimeoutMs,
  type SourceControlJson, type SourceControlProviderMethod, type SourceControlResourceMethod,
} from '@openchamber/sdk';
import { sourceControlProviderSchemasV1 as schemas } from '@openchamber/sdk/schemas';
import type { z } from 'zod';
import { binding } from '../../native.js';
import { hasProperties } from '../shared/guards.js';
import { GuestServiceError, proxyGuestServiceRequest } from '../guests/service.js';
import { createPatAccountAuth } from './pat-account-auth.js';
import { isSourceControlProviderGuest } from './extension-providers.js';
import { isProviderUsername } from './provider-id.js';
import { createStandardMutations } from './standard-mutations.js';
import type { OutboundAttempt, OutboundGrantInput } from './outbound-handles.js';
import type { ProviderSession } from './provider-contract.js';
import type { ExtensionProviderOptions } from '../../../contracts/lib/source-control/extension-provider.js';
export type { ExtensionProviderOptions };
type Create = typeof import('../../../contracts/lib/source-control/extension-provider.js').createExtensionProvider;
type Provider = ReturnType<Create>;
type Resources = Provider['resources'];
type Mutations = Provider['mutations'];
type MutationRequest = { context: SourceControlJson; kind: string; input: SourceControlJson; replayOf?: SourceControlJson };
type Descriptor = ExtensionProviderOptions['descriptor'];
type ProxyResponse = Awaited<ReturnType<typeof proxyGuestServiceRequest>>;
type Data<M extends SourceControlProviderMethod> = z.output<typeof schemas.data[M]>;
type Answer<M extends SourceControlProviderMethod> = { data: Data<M>; outbound: OutboundAttempt[] };
type User = { login: string; id: number | string };
type Forward = { instance: string; token?: string | null; user: User | null; login?: string | null;
  input: SourceControlJson; tokenless?: boolean };
type Grant = { guestId: string; deadline: number; methods: readonly string[]; readOnly: readonly string[]; method: SourceControlProviderMethod };
const readOnly = Object.freeze(['GET']);
const grantInput = binding<(descriptor: Descriptor, request: Forward, valid: typeof isProviderUsername, grant?: Grant) =>
  OutboundGrantInput>('forges.proxyGrant');
const serviceError = binding<(descriptor: Descriptor, code: string, detail?: string, attempts?: OutboundAttempt[]) =>
  Error>('forges.proxyError');
function parse(body: string) {
  try { return schemas.envelope.safeParse(JSON.parse(body)); } catch { return null; }
}
function decode(path: string) {
  try { return decodeURIComponent(path); } catch { return null; }
}
const answer = binding<<M extends SourceControlProviderMethod>(descriptor: Descriptor, method: M, request: Forward,
  attempts: OutboundAttempt[], response: ProxyResponse, sdk: typeof schemas, parser: typeof parse) => Answer<M>>('forges.proxyAnswer');
const userOf = binding<(user: ReturnType<ReturnType<typeof createPatAccountAuth>['userFor']>) => User | null>('forges.proxyUser');
const inputOf = binding<<Input extends object>(descriptor: Descriptor, input: Input, mutation: boolean) => SourceControlJson>('forges.proxyInput');
const format = binding<<M extends SourceControlResourceMethod>(descriptor: Descriptor, method: M,
  args: Parameters<Resources[M]>[0], reply: Answer<M>, path: typeof decode) =>
  Awaited<ReturnType<Resources[M]>>>('forges.proxyRead');
const target = binding<(descriptor: Descriptor, args: Parameters<Mutations['resolveTarget']>[0],
  reply: Answer<'mutation.resolveTarget'>, equal: typeof isDeepStrictEqual) => Data<'mutation.resolveTarget'>>('forges.proxyTarget');
const classifyError = binding<Mutations['classifyError']>('forges.proxyClassify');
const json = <Input extends object>(input: Input): SourceControlJson => JSON.parse(JSON.stringify(input));
export const createExtensionProvider: Create = ({ descriptor, guest, currentGuest, reconcile, store: section, events,
  handles, persistPath, proxy = proxyGuestServiceRequest }) => {
  let disposed = false;
  const guard = <A extends unknown[], R>(write: (...args: A) => Promise<R>) =>
    (...args: A) => disposed ? Promise.reject<R>(serviceError(descriptor, 'disposed')) : write(...args);
  const store = Object.freeze({
    ...section, setAccount: guard(section.setAccount), activate: guard(section.activate),
    markAccountInvalid: guard(section.markAccountInvalid), setCliActive: guard(section.setCliActive),
    setCliDisabled: guard(section.setCliDisabled),
  });
  async function eligible() {
    let current;
    try { current = await currentGuest(guest.id); }
    catch (error) {
      const message = hasProperties(error) ? error.message ?? error : error;
      throw serviceError(descriptor, 'NO_SERVICE', `the extension catalog could not be read: ${message}`, []);
    }
    if (isSourceControlProviderGuest(current)) return current;
    void Promise.resolve().then(reconcile).catch(error => {
      console.warn('[source-control] Failed to withdraw an extension Git host:', error?.message ?? error);
    });
    throw serviceError(descriptor, 'NO_SERVICE', 'the extension may no longer serve this Git host', []);
  }
  async function forward<M extends SourceControlProviderMethod>(method: M, request: Forward) {
    grantInput(descriptor, request, isProviderUsername);
    const current = await eligible();
    const timeoutMs = sourceControlProviderTimeoutMs(method);
    const grant = handles.mint(grantInput(descriptor, request, isProviderUsername, {
      guestId: guest.id, deadline: Date.now() + timeoutMs, methods: SOURCE_CONTROL_OUTBOUND_METHODS, readOnly, method,
    }));
    try {
      let response;
      try {
        response = await proxy({
          guestId: guest.id, guestName: guest.name, packageRoot: guest.packageRoot, service: guest.service,
          granted: current.capabilityGrants, persistPath, method: 'POST', path: SOURCE_CONTROL_PROVIDER_PATH,
          body: JSON.stringify({ v: SOURCE_CONTROL_PROVIDER_WIRE_VERSION, requestId: randomUUID(), method,
            provider: descriptor.id, session: { instance: request.instance, handle: grant.handle, user: request.user }, input: request.input }),
          timeoutMs, responseMax: SOURCE_CONTROL_PROVIDER_RESPONSE_MAX, idleStopMs: SOURCE_CONTROL_PROVIDER_IDLE_MS,
        });
      } catch (error) {
        if (!(error instanceof GuestServiceError)) throw error;
        throw serviceError(descriptor, error.code, error.message, grant.outbound);
      }
      return answer(descriptor, method, request, grant.outbound, response, schemas, parse);
    } catch (error) {
      if (request.tokenless) {
        if (error == null) throw new TypeError(`Cannot set properties of ${error} (setting 'sourceControlServiceLogin')`);
        Object.assign(error, { sourceControlServiceLogin: true });
      }
      throw error;
    } finally { grant.revoke(); }
  }
  const serviceLogin = descriptor.authMethods.cli && descriptor.authMethods.cli.kind === 'service';
  const classifyFailure: Provider['classifyFailure'] = error => error?.kind ?? 'provider-error';
  const accounts = createPatAccountAuth({
    descriptor, store, events, classifyFailure,
    verify: async (instance, token, credentials) => (await forward('auth.verify', {
      instance, token, user: null, login: credentials?.username ?? null, input: {},
    })).data.user,
    probe: async instance => (await forward('auth.probe', { instance, user: null, input: {} })).data,
    cli: serviceLogin ? {
      status: async instance => (await forward('auth.status', { instance, user: null, input: {}, tokenless: true })).data.user,
      listInstances: async () => [...descriptor.instance.defaultInstances],
    } : null,
  });
  async function send<M extends SourceControlProviderMethod>(method: M, session: ProviderSession, input: SourceControlJson) {
    const { instance, accountId, credentialRevision, persisted } = session;
    try {
      const token = accounts.tokenFor(session);
      const user = userOf(persisted ? (await store.readAccount(instance, accountId, credentialRevision))?.user : accounts.userFor(session));
      return await forward(method, { instance, token, user, login: accounts.loginFor(session) ?? null, input,
        tokenless: serviceLogin && session.secretKind === 'cli' });
    } catch (error) {
      if (hasProperties(error) && error.status === 401) Object.assign(error, {
        sourceControlIdentity: { provider: descriptor.id, instance, accountId }, sourceControlPersistedAccount: persisted,
      });
      throw error;
    }
  }
  const read = <M extends SourceControlResourceMethod>(method: M) => async (args: Parameters<Resources[M]>[0]) => {
    const { session, ...input } = args;
    const response = await send(method, session, inputOf(descriptor, input, false));
    return format(descriptor, method, args, response, decode);
  };
  const resources = Object.freeze<Resources>({
    async changeRequestStatus(args) {
      const { session, ...input } = args;
      return format(descriptor, 'changeRequestStatus', args, await send('changeRequestStatus', session, json(input)), decode);
    },
    listChangeRequests: read('listChangeRequests'), changeRequestContext: read('changeRequestContext'),
    reviewState: read('reviewState'), listIssues: read('listIssues'), getIssue: read('getIssue'),
    issueComments: read('issueComments'), projectUpstream: read('projectUpstream'), projectBranches: read('projectBranches'),
    listLabels: read('listLabels'), listReviewerCandidates: read('listReviewerCandidates'),
    readChangeRequestPatch: read('readChangeRequestPatch'), readChangeRequestFile: read('readChangeRequestFile'),
    liveSummaries: async ({ session, refs, issueRefs }) => (await send('liveSummaries', session, json({ refs, issueRefs }))).data,
    readChangeRequestHead: read('readChangeRequestHead'),
    async resolveChangeRequestSource(args) {
      const { session, context, directory, remote, project, number, expectedHeadSha } = args;
      const response = await send('resolveChangeRequestSource', session, json({ context, directory, remote, project, number, expectedHeadSha }));
      return format(descriptor, 'resolveChangeRequestSource', args, response, decode);
    },
  });
  const step = <M extends 'mutation.perform' | 'mutation.reconcile'>(method: M) =>
    async ({ session, route, kind, input, resolved }: Parameters<Mutations['perform']>[0]) =>
      (await send(method, session, { route, kind, input: inputOf(descriptor, input, true), resolved: json(resolved) })).data;
  const mutations = Object.freeze<Mutations>({
    ...createStandardMutations(descriptor),
    async resolveTarget(args) {
      const { session, kind, input, context, replayOf } = args;
      const request: MutationRequest = { context: json(context), kind, input: inputOf(descriptor, input, true) };
      if (replayOf) request.replayOf = json({ target: replayOf.target });
      return target(descriptor, args, await send('mutation.resolveTarget', session, request), isDeepStrictEqual);
    },
    perform: step('mutation.perform'), reconcile: step('mutation.reconcile'), classifyError,
  });
  return Object.freeze({ descriptor, classifyFailure, auth: accounts.auth,
    transport: Object.freeze({ readCredential: accounts.readCredential }), resources, mutations,
    dispose: () => { disposed = true; },
  });
};
