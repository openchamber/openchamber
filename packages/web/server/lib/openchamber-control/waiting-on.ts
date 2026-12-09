import { asNonEmptyString, isRecord, isString } from '../shared/guards.js';
import type { JsonValue } from '../shared/json-values.js';
import type { PendingPermission, PendingRequests, WaitingRequest } from './contracts.js';

interface WaitingOnDependencies {
  readPendingRequests: () => { [sessionID: string]: PendingRequests };
  isRunning: (sessionID: string) => Promise<boolean>;
}

interface DispatchedPrompt {
  promptDispatched: boolean;
  dispatchedAsCommand?: boolean;
}

type RunningBefore = boolean | 'unknown';

const PROMPT_WAITS_NOTE = 'The session is waiting for the user to answer what waitingOn lists. Your prompt is in its inbox, and its agent may not read it until the user answers there. Send the user to that session to answer; don\'t report the prompt as read.';

const PROMPT_WAIT_UNKNOWN_NOTE = 'The prompt was sent, but whether the session waits for the user could not be read. Its agent may not read the prompt until the user answers a request open in that session; check it with session.status before reporting the prompt as read.';

const textOf = (value: JsonValue | undefined) => asNonEmptyString(value) ?? '';
const listOf = (value: JsonValue | undefined) => (Array.isArray(value) ? value : []);

const questionsOf = (fields: JsonValue | undefined) => listOf(fields).flatMap((field) => {
  if (!isRecord(field) || field.hidden === true) return [];
  const question = asNonEmptyString(field.description) ?? asNonEmptyString(field.title);
  return question ? [question] : [];
});

const pageOf = (page: PendingRequests['pages'][number]): WaitingRequest => ({ kind: 'page', title: textOf(page.title) });

const formOf = (form: PendingRequests['forms'][number]): WaitingRequest => ({ kind: 'form', title: textOf(form.title), questions: questionsOf(form.fields) });

const permissionOf = (permission: PendingPermission): WaitingRequest => ({
  kind: 'permission',
  action: textOf(permission.action),
  resources: listOf(permission.resources).filter(isString),
});

export const createWaitingOn = ({ readPendingRequests, isRunning }: WaitingOnDependencies) => {
  const waitingOn = (sessionID: string): WaitingRequest[] => {
    const pending = readPendingRequests()[sessionID];
    if (!pending) return [];
    return [...pending.pages.map(pageOf), ...pending.forms.map(formOf), ...pending.permissions.map(permissionOf)];
  };

  const runningBeforePrompt = async (sessionID: string): Promise<RunningBefore> => {
    try {
      return await isRunning(sessionID);
    } catch (error) {
      console.warn('[session.send] could not read whether the session runs:', error instanceof Error ? error.message : error);
      return 'unknown';
    }
  };

  const withPromptHold = <Result extends DispatchedPrompt>(sessionID: string, runningBefore: RunningBefore, result: Result, promptedByAgent: boolean) => {
    if (!result.promptDispatched || runningBefore === false) return result;
    if (runningBefore === 'unknown') return { ...result, waitingOnUnknown: true as const, note: PROMPT_WAIT_UNKNOWN_NOTE };
    const endsPageWaits = !promptedByAgent || result.dispatchedAsCommand === true;
    const open = waitingOn(sessionID).filter((request) => request.kind !== 'page' || !endsPageWaits);
    if (open.length === 0) return result;
    return { ...result, waitingOn: open, note: PROMPT_WAITS_NOTE };
  };

  return { waitingOn, runningBeforePrompt, withPromptHold };
};
