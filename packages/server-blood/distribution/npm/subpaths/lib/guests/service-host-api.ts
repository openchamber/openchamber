import { isClientError } from '../../client-error.js';
import { isGuestApproved, requestedGuestCapabilities, SERVICE_EVENT_DATA_MAX, SERVICE_EVENT_RATE_MAX, SERVICE_HOST_PATH,
  SERVICE_MARK_RATE_MAX, SERVICE_MARKS_MAX } from '@openchamber/sdk';
import { serviceHostCallSchema } from '@openchamber/sdk/schemas';
import { z } from 'zod';
import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/guests/service-host-api.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { getGuestAuth, guestAuthPersistPath } from './auth-store.js';
import { listInstalledGuests, setGuestConfigurationNote } from './catalog.js';
import { createEventRate, SERVICE_EVENT_CHARS_PER_SECOND } from './event-rate.js';
import { setHostCallbackRoute } from './host-callback.js';
import { hasErrorMessage } from './input-guards.js';
import { createGuestPluginOptionsAccess, guestPluginOptionsPersistPath } from './opencode-plugin-options.js';
import { extensionsPersistPath } from './persist.js';
import { ProviderAccountsError } from './provider-accounts.js';
import { guestIdOfServiceToken, readGuestServiceLocale } from './service.js';
import { serviceSettingsOf } from './settings.js';
export type { ServiceHostApiOptions, ServiceHostControl } from '../../../contracts/lib/guests/service-host-api.js';

type Guest = Awaited<ReturnType<API.ServiceHostApiOptions['listGuests']>>[number];
type Call = z.infer<typeof serviceHostCallSchema>;
type Reply = Awaited<ReturnType<ReturnType<typeof API.createServiceHostApi>['serve']>>;
type Success = Extract<Reply, { body: { result: object } }>['body']['result'];
const granted = binding<(guest: Guest, method: Call['method']) => string | null>('spaces.hostGrant');
const spend = binding<(history: Map<string, number[]>, guest: string, now: number, period: number, limit: number) => boolean>('spaces.hostBudget');
const fail = (status: number, code: string, message: string) => ({ status, body: { error: { message, code } } });
const ok = (result: Success) => ({ status: 200, body: { result } });
const ended = () => fail(401, 'HANDLE_UNKNOWN', 'This service is no longer running.');
const paused = () => fail(403, 'DISABLED', 'The extension is paused or not approved.');
const denied = (message: string) => fail(403, 'NOT_GRANTED', message);
const limited = (message: string) => fail(429, 'TOO_MANY_EVENTS', message);
const excess = () => fail(429, 'TOO_MANY_PROMPTS', 'A service sends at most 60 prompts an hour.');
const status = z.object({ statusCode: z.number().int() });
const label = z.string().regex(/^[A-Za-z]{1,64}$/);
const problem = z.object({ name: label.catch('Error'), _tag: label.optional().catch(undefined), status: z.number().int().optional().catch(undefined) });
function describe(error: Error) {
  if (error instanceof ProviderAccountsError) return error.message;
  if (isClientError(error)) return `OpenCode client ${error.reason}`;
  const parsed = problem.parse(error);
  return `OpenCode ${parsed._tag ?? parsed.name}${parsed.status === undefined ? '' : ` (status ${parsed.status})`}`;
}
function permission(guest: Guest, method: Call['method']) {
  const missing = granted(guest, method);
  return missing ? denied(`This call needs the "${missing}" approval. Ask the user to approve the extension in Settings → Extensions.`) : null;
}
export const createServiceHostApi: typeof API.createServiceHostApi = options => {
  const { control, providerAccounts, guestIdOfToken: owner = guestIdOfServiceToken, now = Date.now,
    opencodePluginOptions: plugin, readLocale = () => readGuestServiceLocale() } = options;
  const event = createEventRate({ events: SERVICE_EVENT_RATE_MAX, chars: SERVICE_EVENT_CHARS_PER_SECOND }, now);
  function budget(limit: number, window = 60000) {
    const history = new Map<string, number[]>();
    return (id: string) => spend(history, id, now(), window, limit);
  }
  const prompt = budget(60, 3600000);
  const mark = budget(SERVICE_MARK_RATE_MAX);
  const configuration = budget(30);
  const updateOptions = budget(30);
  async function approved(id: string) {
    const guest = (await options.listGuests()).find(item => item.id === id);
    if (!guest || guest.enabled === false) return null;
    return isGuestApproved({ requested: requestedGuestCapabilities(guest), granted: guest.capabilityGrants ?? [] }) ? guest : null;
  }
  async function directory(id: string) {
    const path = await control.resolveSessionDirectory(id);
    if (!path) throw new OpenChamberControlError('Session not found', 404);
    return path;
  }
  async function run(guest: Guest, bearer: string, { method, input }: Call): Promise<Reply> {
    const { id } = guest;
    const refused = permission(guest, method);
    if (refused) return refused;
    switch (method) {
      case 'sessions.start': {
        if (!prompt(id)) return excess();
        const result = await control.execute('session.create', input, undefined, { startedByExtension: id });
        return ok({ sessionId: result.sessionId, directory: result.directory ?? null });
      }
      case 'sessions.send':
        if (!prompt(id)) return excess();
        await control.dismissOpenForms(input.sessionId);
        await control.execute('session.send', input);
        return ok({ sent: true });
      case 'sessions.retry':
      case 'sessions.lastReply': {
        const retry = method === 'sessions.retry';
        if (!retry && guest.sessionControl?.content !== true) return denied('Reading a reply needs sessionControl.content in the manifest.');
        const { sessionId } = input;
        const { messages } = await control.execute('session.messages', {
          sessionId, role: retry ? 'user' : 'assistant', limit: retry ? 20 : 1,
        }, await directory(sessionId));
        if (!retry) return ok({ reply: messages?.[0]?.text ?? null });
        const text = messages?.findLast(item => !item.attached)?.text;
        if (!text) return fail(409, 'NOTHING_TO_RETRY', 'The session has no message to send again.');
        if (!prompt(id)) return excess();
        await control.execute('session.send', { sessionId, prompt: text });
        return ok({ sent: true });
      }
      case 'sessions.status': {
        const result = await control.execute('session.status', input, await directory(input.sessionId));
        return ok({ status: result.sessionStatus?.type ?? 'idle' });
      }
      case 'sessions.stop': return ok({ stopped: await control.stopSession(input.sessionId) });
      case 'sessions.answerPermission':
      case 'sessions.answerForm':
        if (guest.sessionControl?.answers !== true) return denied('Answering the agent needs sessionControl.answers in the manifest.');
        if (method === 'sessions.answerPermission') {
          await control.answerPermission({ sessionID: input.sessionId, requestID: input.requestId,
            decision: input.decision === 'allow' ? 'once' : 'reject', message: input.decision === 'deny' ? input.message : undefined });
        } else await control.answerForm({ sessionID: input.sessionId, formID: input.formId, answer: input.values, message: input.message });
        return ok({ answered: true });
      case 'instructions.set':
        await options.instructions.set(id, input.directory, input.text);
        return ok({ saved: true });
      case 'panels.emit': {
        const size = JSON.stringify(input.data ?? null).length;
        if (size > SERVICE_EVENT_DATA_MAX) return fail(413, 'EVENT_TOO_LARGE', `An event carries at most ${SERVICE_EVENT_DATA_MAX} characters of JSON.`);
        if (!event(id, size)) return limited(`A service sends at most ${SERVICE_EVENT_RATE_MAX} events or ${SERVICE_EVENT_CHARS_PER_SECOND} characters a second.`);
        options.emitToFrames(id, input.topic, input.data ?? null);
        return ok({ delivered: true });
      }
      case 'settings.read': return ok({ settings: await options.readSettings(guest) });
      case 'locale.read': return ok({ locale: await readLocale() });
      case 'opencodePlugin.getOptions':
      case 'opencodePlugin.setOptions': {
        if (!guest.opencodePlugin) return denied('This call needs contributes.opencodePlugin in the manifest.');
        if (!plugin) return fail(501, 'UNSUPPORTED', 'OpenCode plugin options are unavailable on this host.');
        if (method === 'opencodePlugin.getOptions') return ok(await plugin.get(guest));
        if (!updateOptions(id)) return limited('A service updates its OpenCode plugin options at most 30 times a minute.');
        const result = await plugin.set(guest, input);
        if (!result.ok) return result.error === 'vault-unavailable' ? fail(503, 'VAULT_UNAVAILABLE', result.message)
          : fail(400, 'INVALID_OPTIONS', result.message);
        return ok({ options: result.options, secretsSet: result.secretsSet, applied: result.applied });
      }
      case 'status.set':
        if (!configuration(id)) return limited('A service sets its status at most 30 times a minute.');
        options.setConfigurationNote(id, input.needsConfiguration);
        return ok({ saved: true });
      case 'marks.set': {
        if (guest.marks !== true) return denied('Setting a mark needs contributes.marks in the manifest.');
        const result = options.marks.set(id, bearer, input.target, input.mark, () => mark(id));
        if (result === 'ended') return ended();
        if (result === 'limited') return limited(`A service changes its marks at most ${SERVICE_MARK_RATE_MAX} times a minute.`);
        if (result === 'full') return fail(409, 'TOO_MANY_MARKS', `A service holds at most ${SERVICE_MARKS_MAX} marks; remove one first.`);
        return ok({ saved: true });
      }
      case 'notifications.send': {
        if (!requestedGuestCapabilities(guest).includes('notify')) return denied('Sending notifications needs notify in contributes.capabilities.');
        if (!options.notify) return fail(503, 'HOST_UNAVAILABLE', 'Extension notifications are unavailable.');
        const result = await options.notify.send(id, input, { verifyActive: () => owner(bearer) === id });
        return result.ok ? ok(result.result) : fail(result.status, result.code, result.message);
      }
      case 'providerAccounts.list':
      case 'providerAccounts.activate': {
        if (!guest.providerAccounts) return denied('This call needs contributes.providerAccounts in the manifest.');
        const recheck = async () => {
          const current = await approved(id);
          if (owner(bearer) !== id) return ended();
          return current?.providerAccounts ? permission(current, method) : paused();
        };
        try {
          if (method === 'providerAccounts.list') {
            const providers = await providerAccounts.list();
            return await recheck() ?? ok({ providers });
          }
          const result = await providerAccounts.activate(input, async () => await recheck() === null);
          const error = await recheck();
          if (error) return error;
          if (result === 'refused') return paused();
          if (result === 'missing') return fail(404, 'ACCOUNT_NOT_FOUND', 'That provider does not have the requested stored account.');
          return ok(result);
        } catch (error) {
          console.warn(`[service-host] ${method} failed: ${describe(error instanceof Error ? error : new Error())}`);
          return fail(502, 'PROVIDER_ACCOUNTS_UNAVAILABLE', 'OpenChamber could not read or confirm the provider accounts.');
        }
      }
    }
    return fail(400, 'BAD_REQUEST', 'Unknown call.');
  }
  const refusal = (bearer: string) => owner(bearer) ? null : ended();
  const serve: ReturnType<typeof API.createServiceHostApi>['serve'] = async ({ body, bearer }) => {
    const call = serviceHostCallSchema.safeParse(body);
    if (!call.success) return fail(400, 'BAD_REQUEST', call.error.issues[0]?.message ?? 'The call does not parse.');
    const id = owner(bearer);
    if (!id) return ended();
    const guest = await approved(id);
    if (!guest) return paused();
    try { return await run(guest, bearer, call.data); }
    catch (error) {
      const code = status.safeParse(error).data?.statusCode ?? 500;
      const message = hasErrorMessage(error) ? error.message : undefined;
      if (code >= 500) console.warn('[service-host] a session call failed:', message ?? error);
      return fail(code, 'SESSION_FAILED', code >= 500 ? 'OpenChamber could not reach the session.' : String(message ?? 'The call was refused.'));
    }
  };
  return { serve, refusal, register: () => setHostCallbackRoute(SERVICE_HOST_PATH, { serve, refusal }) };
};
export const registerServiceHostApi: typeof API.registerServiceHostApi = ({
  dataDir, broadcast, refreshManagedConfig = async () => ({ updated: false }), supportsSecrets, ...options
}) => {
  const changed = (guestId: string) => broadcast({ type: 'openchamber:guest-plugin-options-changed', properties: { guestId } });
  createServiceHostApi({
    ...options,
    listGuests: () => listInstalledGuests({ persistPath: extensionsPersistPath(dataDir) }),
    readSettings: async guest => serviceSettingsOf(await getGuestAuth(guest.id, guestAuthPersistPath(dataDir)), guest),
    opencodePluginOptions: createGuestPluginOptionsAccess(guestPluginOptionsPersistPath(dataDir), refreshManagedConfig, changed,
      { vault: options.pluginSecretVault, supportsSecrets }),
    emitToFrames: (guestId, topic, data) => broadcast({ type: 'openchamber:guest-service-event', properties: { guestId, topic, data } }),
    setConfigurationNote(guestId, message) {
      if (setGuestConfigurationNote(guestId, message)) broadcast({ type: 'openchamber:guests-changed', properties: {} });
    },
  }).register();
};
