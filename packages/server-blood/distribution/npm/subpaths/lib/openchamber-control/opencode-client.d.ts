import type { OpenCode, OpenCodeClient, SessionFormReplyInput } from '@opencode/client';
import type { AcceptedOpenCodeClient } from '../openchamber-sessions/opencode-client-contract.js';
import type { FormValues } from './form-answer.js';

export interface ControlFormApi extends Omit<OpenCodeClient['session']['form'], 'reply'> {
  reply(input: Omit<SessionFormReplyInput, 'answer'> & { answer: FormValues }, options?: OpenCode.RequestOptions): Promise<void>;
}

export interface ControlSessionApi extends Omit<OpenCodeClient['session'], 'form'> {
  form: ControlFormApi;
}

export interface ControlClient extends Omit<AcceptedOpenCodeClient, 'session'> {
  session: ControlSessionApi;
}
