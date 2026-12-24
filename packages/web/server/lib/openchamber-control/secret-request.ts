import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { isString } from '../shared/guards.js';
import { isRecord } from '../shared/object-guards.js';
import { OpenChamberControlError, controlErrorFields } from './error.js';
import { createPageAnswers } from './render-page.js';
import { createSecretRuns } from './secret-run.js';
import type { SavedSecretStore } from './secret-run.js';
import { EnvironmentConflictError } from '../environment/store.js';
import type { EnvironmentStore } from '../environment/store.js';
import { MAX_SECRET_VALUE_LENGTH, isSecretName } from '../environment/variables.js';
import type { ActionContext, ControlInput } from './contracts.js';

interface SecretInput {
  label?: unknown;
  reason?: unknown;
  placeholder?: unknown;
}

export interface SecretAnswerInput {
  sessionId?: unknown;
  callId?: unknown;
  declined?: unknown;
  value?: unknown;
  values?: unknown;
  remember?: unknown;
  save?: unknown;
  saveGlobally?: unknown;
  saved?: unknown;
  env?: unknown;
}

interface SecretForgetInput {
  saved?: unknown;
}

interface SavedSecretsOptions {
  store: Pick<EnvironmentStore, 'projectSecrets' | 'userSecrets' | 'updateUser' | 'updateProject' | 'removeSecrets'>;
  projectIdFor: (directory: string) => Promise<string | null>;
}

interface SecretContext extends ActionContext {
  sessionId?: string | null;
  callId?: string | null;
}

interface SecretFilesOptions {
  directory: string;
  now?: () => number;
  fsPromises?: Pick<typeof fs, 'mkdir' | 'chmod' | 'writeFile' | 'rm' | 'readdir' | 'stat'>;
}

interface SecretRequestsOptions {
  isEnabled: () => boolean | Promise<boolean>;
  files?: ReturnType<typeof createSecretFiles> | null;
  onWaitChange?: NonNullable<Parameters<typeof createPageAnswers>[0]>['onWaitChange'];
  hasUnreadChat?: (sessionId: string) => Promise<boolean>;
  leases?: Parameters<typeof createSecretRuns>[0]['leases'];
  saved?: Parameters<typeof createSecretRuns>[0]['saved'];
  runCommand?: Parameters<typeof createSecretRuns>[0]['run'];
}

export const SECRET_REQUEST_MAX_LABEL_LENGTH = 120;
export const SECRET_REQUEST_MAX_REASON_LENGTH = 1000;
export const SECRET_REQUEST_MAX_PLACEHOLDER_LENGTH = 80;
export const SECRET_FILE_LIFETIME_MS = 24 * 60 * 60 * 1000;

const SAVED_NOTE = "The user saved the secret to file, which only this user can read. Read it inside the command that needs it, such as TOKEN=\"$(cat <file>)\" some-cli ...; never print, echo or log it, and never copy it into the project. The file is deleted 24 hours after it was saved.";
const DECLINED_NOTE = "The user declined to give this secret. Continue without it or say what it blocks; ask again only if they want to.";
const CHAT_SENT_EARLIER_NOTE = "The card did not wait: the user had already written in the chat before it appeared, and that message follows this result. Continue from that message; ask for the secret again only if it still fits.";

export const SECRET_REQUEST_CLOSED_IN_CHAT_NOTE = "The user wrote in the chat before the call finished; their message follows this result. If the card was still waiting, they gave no secret; if they pasted one in the chat, tell them to rotate it, since the chat keeps it. A command secret.run had started was stopped.";

export const SECRET_CONNECTION_LOST_NOTE = "The connection to OpenChamber was lost before this call finished, so its card is closed and no result came back. If secret.run had already started its command, that command may have finished or may still be running. Don't call this again on your own: say what is blocked and end your turn; the user can ask you to continue.";

const LISTED_NOTE = "Names only, never values: project holds the ones saved for this session's project, global the ones saved for all projects. Before asking for a secret, look here and reuse the exact name as the env of a secret.run input: the card offers a saved value only for an exact name match, and the user still confirms every use on it.";
const NOTHING_SAVED_HERE_NOTE = "This session runs in an isolated space, which keeps no saved secrets, so secret.run asks the user for every value.";

const NOT_WAITING_MESSAGE = 'This request is no longer waiting for a secret';

export const INSECURE_SECRET_ANSWER_ERROR = 'This window reaches OpenChamber over plain HTTP from another computer, so the secret was not sent. Open OpenChamber over HTTPS, through the relay, or on the computer it runs on.';

export const carriesSecretValue = (input: SecretAnswerInput) =>
  input.value !== undefined || (input.values !== undefined && !(isRecord(input.values) && Object.keys(input.values).length === 0));

const isText = (value: unknown): value is string => isString(value);
const readText = (value: SecretAnswerInput[keyof SecretAnswerInput]) => (isText(value) ? value.trim() : '');

export const createSecretFiles = ({ directory, now = Date.now, fsPromises = fs }: SecretFilesOptions) => {
  const write = async (value: string) => {
    await fsPromises.mkdir(directory, { recursive: true, mode: 0o700 });
    await fsPromises.chmod(directory, 0o700);
    const file = path.join(directory, crypto.randomBytes(16).toString('hex'));
    try {
      await fsPromises.writeFile(file, value, { mode: 0o600, flag: 'wx' });
    } catch (error) {
      await fsPromises.rm(file, { force: true }).catch(() => {});
      throw error;
    }
    return file;
  };

  const remove = (file: string) => fsPromises.rm(file, { force: true });

  const sweep = async () => {
    const names = await fsPromises.readdir(directory).catch(() => []);
    const cutoff = now() - SECRET_FILE_LIFETIME_MS;
    await Promise.all(names.map(async (name) => {
      const file = path.join(directory, name);
      const stat = await fsPromises.stat(file).catch(() => null);
      if (stat && stat.mtimeMs < cutoff) await remove(file).catch(() => {});
    }));
  };

  return { write, remove, sweep };
};

export const createSavedSecrets = ({ store, projectIdFor }: SavedSecretsOptions): SavedSecretStore => ({
  read: async (directory) => {
    const projectId = await projectIdFor(directory);
    return { projectId, project: projectId ? store.projectSecrets(projectId) : {}, global: store.userSecrets() };
  },
  write: async (scope, projectId, patch) => {
    if (scope === 'global') await store.updateUser({ secrets: patch });
    else if (projectId) await store.updateProject(projectId, { secrets: patch });
    else throw new OpenChamberControlError('This session is not in a project', 400);
  },
  remove: async (projectId, expected) => {
    try {
      await store.removeSecrets(projectId, expected);
    } catch (error) {
      if (error instanceof EnvironmentConflictError) {
        throw new OpenChamberControlError(`${error.message} on this card, so nothing was forgotten`, 409);
      }
      throw error;
    }
  },
});

export const createSecretRequests = ({ isEnabled, files, onWaitChange, hasUnreadChat = async () => false, leases, saved, runCommand }: SecretRequestsOptions) => {
  const waits = createPageAnswers({ onWaitChange });
  const runs = createSecretRuns({ waits, hasUnreadChat, leases, saved, run: runCommand });

  const assertEnabled = async () => {
    if (!await isEnabled()) {
      throw new OpenChamberControlError('The secret tool is turned off in OpenChamber settings', 403);
    }
  };

  const run = async (input: Parameters<ReturnType<typeof createSecretRuns>['execute']>[0], options: SecretContext & { authorized?: boolean } = {}) => {
    await assertEnabled();
    return runs.execute(input, options);
  };

  const forget = async (input: SecretForgetInput, call: SecretContext = {}) => {
    await assertEnabled();
    return runs.forget({ includeSaved: input.saved === true }, call);
  };

  const list = async ({ directory }: SecretContext) => {
    await assertEnabled();
    if (!saved) return { project: [], global: [], note: NOTHING_SAVED_HERE_NOTE };
    if (!directory) throw new OpenChamberControlError('This session has no directory to find its project in', 400);
    const stored = await saved.read(directory);
    const usable = (secrets: Record<string, string>) => Object.keys(secrets).filter(isSecretName).sort();
    return { project: usable(stored.project), global: usable(stored.global), note: LISTED_NOTE };
  };

  const request = async (input: SecretInput, { sessionId, callId, directory, signal }: SecretContext = {}) => {
    await assertEnabled();
    if (!files) {
      throw new OpenChamberControlError('This server cannot store secrets', 503);
    }
    const label = readText(input.label);
    const reason = readText(input.reason);
    const placeholder = readText(input.placeholder);
    if (!label || !reason) {
      throw new OpenChamberControlError('label and reason are required: what the secret is, and what you will do with it', 400);
    }
    if (label.length > SECRET_REQUEST_MAX_LABEL_LENGTH) {
      throw new OpenChamberControlError(`label is ${label.length} characters; the limit is ${SECRET_REQUEST_MAX_LABEL_LENGTH}`, 400);
    }
    if (reason.length > SECRET_REQUEST_MAX_REASON_LENGTH) {
      throw new OpenChamberControlError(`reason is ${reason.length} characters; the limit is ${SECRET_REQUEST_MAX_REASON_LENGTH}`, 400);
    }
    if (placeholder.length > SECRET_REQUEST_MAX_PLACEHOLDER_LENGTH) {
      throw new OpenChamberControlError(`placeholder is ${placeholder.length} characters; the limit is ${SECRET_REQUEST_MAX_PLACEHOLDER_LENGTH}`, 400);
    }
    if (!sessionId || !callId) {
      throw new OpenChamberControlError('This connection cannot wait for a secret', 400);
    }
    if (await hasUnreadChat(sessionId)) {
      return { answer: { answered: false, reason: 'chat-sent-earlier' }, note: CHAT_SENT_EARLIER_NOTE };
    }
    const answer = await waits.wait({ sessionId, callId, title: label, directory, signal });
    const data: { file?: unknown } | undefined = answer.data == null ? undefined : Object(answer.data);
    const file = isText(data?.file) ? data.file : null;
    if (signal?.aborted) {
      if (file) await files.remove(file).catch(() => {});
      throw new OpenChamberControlError('The card stopped waiting before the user answered', 499);
    }
    if (answer.summary === 'saved' && file) {
      return { answer: { status: 'saved', file }, note: SAVED_NOTE };
    }
    return { answer: { status: 'declined' }, note: DECLINED_NOTE };
  };

  const settle = (sessionId: string, callId: string, summary: string, data: { file: string } | null) => {
    try {
      waits.answer({ sessionId, callId, summary, data });
    } catch (error) {
      if (controlErrorFields(error)?.statusCode === 404) throw new OpenChamberControlError(NOT_WAITING_MESSAGE, 404);
      throw error;
    }
  };

  const answer = async (input: SecretAnswerInput = {}) => {
    const sessionId = readText(input.sessionId);
    const callId = readText(input.callId);
    if (!sessionId || !callId) {
      throw new OpenChamberControlError('sessionId and callId are required', 400);
    }
    if (input.declined === true) {
      settle(sessionId, callId, 'declined', null);
      return { status: 'declined' };
    }
    if (runs.fieldsFor(sessionId, callId)) return runs.submit(sessionId, callId, input, settle);
    const value = isText(input.value) ? input.value : '';
    if (!value.trim()) {
      throw new OpenChamberControlError('value is required', 400);
    }
    if (value.length > MAX_SECRET_VALUE_LENGTH) {
      throw new OpenChamberControlError(`The secret is ${value.length} characters; the limit is ${MAX_SECRET_VALUE_LENGTH}`, 413);
    }
    if (!files) {
      throw new OpenChamberControlError('This server cannot store secrets', 503);
    }
    const file = await files.write(value);
    try {
      settle(sessionId, callId, 'saved', { file });
    } catch (error) {
      await files.remove(file).catch(() => {});
      throw error;
    }
    return { status: 'saved' };
  };

  const fields = (input: Pick<SecretAnswerInput, 'sessionId' | 'callId'> = {}) => {
    const asked = runs.fieldsFor(readText(input.sessionId), readText(input.callId));
    if (!asked) throw new OpenChamberControlError(NOT_WAITING_MESSAGE, 404);
    return asked;
  };

  const isWaiting = (input: Pick<SecretAnswerInput, 'sessionId' | 'callId'>) => waits.isWaiting(readText(input.sessionId), readText(input.callId));

  const forgetSaved = async (input: Pick<SecretAnswerInput, 'sessionId' | 'callId' | 'env'> = {}) => {
    const card = await runs.forgetSaved(readText(input.sessionId), readText(input.callId), readText(input.env));
    if (!card) throw new OpenChamberControlError(NOT_WAITING_MESSAGE, 404);
    return card;
  };

  const execute = (action: string, input: ControlInput, call: SecretContext & { authorized?: boolean }) => {
    if (action === 'secret.run') return run(input, call);
    if (action === 'secret.forget') return forget(input, call);
    if (action === 'secret.request') return request(input, call);
    if (action === 'secret.list') return list(call);
    throw new OpenChamberControlError(`Unsupported OpenChamber action: ${action}`, 400);
  };

  return { execute, request, run, forget, answer, fields, isWaiting, forgetSaved, release: waits.release };
};
