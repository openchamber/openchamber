import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import { join } from 'node:path';
import { binding } from '../../native.js';
import { cardIds, createPageAnswers } from '../../control-cards.js';
import { EnvironmentConflictError } from '../environment/store.js';
import { MAX_SECRET_VALUE_LENGTH, isSecretName } from '../environment/variables.js';
import { OpenChamberControlError, controlErrorFields } from './error.js';
import { asNonEmptyString } from '../shared/guards.js';
import { createSecretRuns } from './secret-run.js';
import type * as API from '../../../contracts/lib/openchamber-control/secret-request.js';
import type { StoredSecrets } from '../../../contracts/lib/openchamber-control/secret-run.js';
import type { PageAnswer } from '../../../contracts/lib/openchamber-control/render-page.js';
export type * from '../../../contracts/lib/openchamber-control/secret-request.js';

export const SECRET_REQUEST_MAX_LABEL_LENGTH = 120;
export const SECRET_REQUEST_MAX_REASON_LENGTH = 1000;
export const SECRET_REQUEST_MAX_PLACEHOLDER_LENGTH = 80;
export const SECRET_FILE_LIFETIME_MS = 86_400_000;
export const SECRET_REQUEST_CLOSED_IN_CHAT_NOTE = "The user wrote in the chat before the call finished; their message follows this result. If the card was still waiting, they gave no secret; if they pasted one in the chat, tell them to rotate it, since the chat keeps it. A command secret.run had started was stopped.";
export const SECRET_CONNECTION_LOST_NOTE = "The connection to OpenChamber was lost before this call finished, so its card is closed and no result came back. If secret.run had already started its command, that command may have finished or may still be running. Don't call this again on your own: say what is blocked and end your turn; the user can ask you to continue.";
export const INSECURE_SECRET_ANSWER_ERROR = 'This window reaches OpenChamber over plain HTTP from another computer, so the secret was not sent. Open OpenChamber over HTTPS, through the relay, or on the computer it runs on.';
export const carriesSecretValue = binding<typeof API.carriesSecretValue>('control.carries');

export const createSecretFiles: typeof API.createSecretFiles = ({ directory, now = Date.now, fsPromises: io = fs }) => {
  const remove = (file: string) => io.rm(file, { force: true });
  return {
    remove,
    async write(value) {
      await io.mkdir(directory, { recursive: true, mode: 0o700 });
      await io.chmod(directory, 0o700);
      const file = join(directory, randomBytes(16).toString('hex'));
      try { await io.writeFile(file, value, { flag: 'wx', mode: 0o600 }); }
      catch (error) {
        await remove(file).catch(() => undefined);
        throw error;
      }
      return file;
    },
    async sweep() {
      const names = await io.readdir(directory).catch(() => []);
      const cutoff = now() - SECRET_FILE_LIFETIME_MS;
      await Promise.all(names.map(async name => {
        const file = join(directory, name);
        const stat = await io.stat(file).catch(() => null);
        if (stat && stat.mtimeMs < cutoff) await remove(file).catch(() => undefined);
      }));
    },
  };
};

export const createSavedSecrets: typeof API.createSavedSecrets = ({ store, projectIdFor }) => ({
  async read(directory) {
    const projectId = await projectIdFor(directory);
    return { projectId, project: projectId ? store.projectSecrets(projectId) : {}, global: store.userSecrets() };
  },
  async write(scope, projectId, secrets) {
    if (scope === 'global') await store.updateUser({ secrets });
    else if (projectId) await store.updateProject(projectId, { secrets });
    else throw new OpenChamberControlError('This session is not in a project', 400);
  },
  async remove(projectId, expected) {
    try { await store.removeSecrets(projectId, expected); }
    catch (error) {
      if (error instanceof EnvironmentConflictError) throw new OpenChamberControlError(`${error.message} on this card, so nothing was forgotten`, 409);
      throw error;
    }
  },
});

type Requests = ReturnType<typeof API.createSecretRequests>;
type Context = NonNullable<Parameters<Requests['request']>[1]>;
type ErrorType = typeof OpenChamberControlError;
const label = binding<(error: ErrorType, input: Parameters<Requests['request']>[0], session: Context['sessionId'], call: Context['callId']) => string>('control.secretLabel');
const readValue = binding<(error: ErrorType, value: API.SecretAnswerInput['value'], limit: number) => string>('control.secretValue');
const result = binding<(answer: PageAnswer | null) => Awaited<ReturnType<Requests['request']>>>('control.secretResult');
const names = binding<(stored: StoredSecrets | null, valid: typeof isSecretName) => { project: string[]; global: string[]; note: string }>('control.secretList');
const expired = () => new OpenChamberControlError('This request is no longer waiting for a secret', 404);
const noStorage = () => new OpenChamberControlError('This server cannot store secrets', 503);

export const createSecretRequests: typeof API.createSecretRequests = ({
  isEnabled, files, onWaitChange, hasUnreadChat = async () => false, leases, saved,
}) => {
  const waits = createPageAnswers({ onWaitChange });
  const runs = createSecretRuns({ waits, hasUnreadChat, leases, saved });
  const enabled = async () => {
    if (!await isEnabled()) throw new OpenChamberControlError('The secret tool is turned off in OpenChamber settings', 403);
  };
  const run: Requests['run'] = async (input, call = {}) => {
    await enabled();
    return runs.execute(input, call);
  };
  const forget: Requests['forget'] = async (input, call = {}) => {
    await enabled();
    return runs.forget({ includeSaved: input.saved === true }, call);
  };
  async function list({ directory }: Parameters<Requests['execute']>[2]) {
    await enabled();
    if (!saved) return names(null, isSecretName);
    if (!directory) throw new OpenChamberControlError('This session has no directory to find its project in', 400);
    return names(await saved.read(directory), isSecretName);
  }
  const request: Requests['request'] = async (input, { sessionId, callId, directory, signal } = {}) => {
    await enabled();
    if (!files) throw noStorage();
    const title = label(OpenChamberControlError, input, sessionId, callId);
    if (await hasUnreadChat(sessionId!)) return result(null);
    const reply = result(await waits.wait({ sessionId: sessionId!, callId: callId!, title, directory, signal }));
    if (signal?.aborted) {
      if (reply.answer.file) await files.remove(reply.answer.file).catch(() => undefined);
      throw new OpenChamberControlError('The card stopped waiting before the user answered', 499);
    }
    return reply;
  };
  function settle(sessionId: string, callId: string, summary: string, data: { file: string } | null) {
    try { waits.answer({ sessionId, callId, summary, data }); }
    catch (error) {
      if (controlErrorFields(error)?.statusCode === 404) throw expired();
      throw error;
    }
  }
  return {
    run, request, forget, release: waits.release,
    execute(action, input, call) {
      switch (action) {
        case 'secret.run': return run(input, call);
        case 'secret.request': return request(input, call);
        case 'secret.forget': return forget(input, call);
        case 'secret.list': return list(call);
        default: throw new OpenChamberControlError(`Unsupported OpenChamber action: ${action}`, 400);
      }
    },
    async answer(input = {}) {
      const { sessionId, callId } = cardIds(input, true);
      if (input.declined === true) {
        settle(sessionId, callId, 'declined', null);
        return { status: 'declined' };
      }
      if (runs.fieldsFor(sessionId, callId)) return runs.submit(sessionId, callId, input, settle);
      const value = readValue(OpenChamberControlError, input.value, MAX_SECRET_VALUE_LENGTH);
      if (!files) throw noStorage();
      const file = await files.write(value);
      try { settle(sessionId, callId, 'saved', { file }); }
      catch (error) {
        await files.remove(file).catch(() => undefined);
        throw error;
      }
      return { status: 'saved' };
    },
    fields(input = {}) {
      const { sessionId, callId } = cardIds(input);
      const fields = runs.fieldsFor(sessionId, callId);
      if (!fields) throw expired();
      return fields;
    },
    isWaiting(input) {
      const { sessionId, callId } = cardIds(input);
      return waits.isWaiting(sessionId, callId);
    },
    async forgetSaved(input = {}) {
      const { sessionId, callId } = cardIds(input);
      const card = await runs.forgetSaved(sessionId, callId, asNonEmptyString(input.env) ?? '');
      if (!card) throw expired();
      return card;
    },
  };
};
