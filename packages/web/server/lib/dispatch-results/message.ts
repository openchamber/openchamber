import { outcomeBody } from './result-text.js';
import type { SessionReport, WaitNote } from './report.js';
import type { measureAssignment } from './assignment.js';

export const DISPATCH_RESULT_SOURCE = 'openchamber-session';

const ID_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

export interface DispatchOutcome {
  state: 'completed' | 'error' | 'cancelled';
  text: string;
  errorMessage: string;
}

interface ResultOrigin {
  kind: 'node';
  id: string;
  name: string;
}

export const REPORT_CAUSES = ['asks', 'answer', 'reply', 'stopped', 'hung', 'works'] as const;
export type ReportCause = typeof REPORT_CAUSES[number];
export const ASKS_LINE = 'Something it runs waits on an answer or an approval right now.';
export const OVER_ESTIMATE_LINE = 'It is being told to stop polling and report the cause.';

export interface DispatchResultMessage {
  text: string;
  description: string;
  metadata: {
    source: typeof DISPATCH_RESULT_SOURCE;
    sessionID: string;
    assignment?: ReturnType<typeof measureAssignment>;
    state: DispatchOutcome['state'];
    status?: SessionReport['state'] | undefined;
    title?: string | undefined;
    origin?: ResultOrigin | undefined;
    chosenByAuto?: true | undefined;
    wakesLead?: true | undefined;
    cause?: ReportCause | undefined;
    wait?: WaitNote | undefined;
    lands?: true | undefined;
  };
}

export const createMessageId = (now: number) => {
  const time = (BigInt(now) * 0x1000n + BigInt(Math.floor(Math.random() * 0x1000))).toString(16).padStart(12, '0').slice(-12);
  let random = '';
  for (let index = 0; index < 14; index += 1) random += ID_CHARS[Math.floor(Math.random() * ID_CHARS.length)];
  return `msg_${time}${random}`;
};

export const escapeAttribute = (value: string) => value
  .replace(/&/g, '&amp;')
  .replace(/"/g, '&quot;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;');

const ENVELOPE = /^<openchamber-session\b[^>]*>\n([\s\S]*)\n<\/openchamber-session>$/;

export const dispatchResultBody = (text: string) => ENVELOPE.exec(text)?.[1] ?? text;

const keepInside = (body: string) => body.replace(/<(?=\s*(?:\/\s*)?openchamber-session(?![\w-]))/gi, '<\\');

export const buildDispatchResultMessage = ({ sessionId, title, outcome, body = outcomeBody(outcome, sessionId), status, origin, chosenByAuto, wakesLead, cause }: {
  sessionId: string;
  title: string;
  outcome: DispatchOutcome;
  body?: string;
  status?: SessionReport['state'] | undefined;
  origin?: ResultOrigin | undefined;
  chosenByAuto?: true | undefined;
  wakesLead?: true | undefined;
  cause?: ReportCause | undefined;
}): DispatchResultMessage => {
  const label = title || 'Dispatched session';
  const machine = origin ? ` machine="${escapeAttribute(origin.name)}"` : '';
  const attributes = `sessionID="${escapeAttribute(sessionId)}" state="${outcome.state}"${status ? ` status="${status}"` : ''} title="${escapeAttribute(label)}"${machine}`;
  const metadata: DispatchResultMessage['metadata'] = { source: DISPATCH_RESULT_SOURCE, sessionID: sessionId, state: outcome.state };
  if (status) metadata.status = status;
  if (title) metadata.title = title;
  if (origin) metadata.origin = origin;
  if (chosenByAuto) metadata.chosenByAuto = true;
  if (wakesLead) metadata.wakesLead = true;
  if (cause) metadata.cause = cause;
  return {
    text: `<openchamber-session ${attributes}>\n${keepInside(body)}\n</openchamber-session>`,
    description: label,
    metadata,
  };
};
