import type { SessionCreateInput } from '@opencode/client';
import { binding } from '../../native.js';
import { OPERATOR_CHILD_NOTE_SOURCE, OPERATOR_CHILD_STATUS_NOTE, REPORT_TOOL } from '../../operator-child.js';
import { OPERATOR_CHILD_KIND } from '../session-lineage.js';
import { asNonEmptyString, hasProperties } from '../shared/guards.js';
import { hasMessage } from './contracts.js';
import type * as API from '../../../contracts/lib/openchamber-sessions/create-session.js';
export type * from '../../../contracts/lib/openchamber-sessions/create-session.js';
export { OPERATOR_CHILD_NOTE_SOURCE, OPERATOR_CHILD_STATUS_NOTE };

export const OPERATOR_CHILD_RULES: typeof API.OPERATOR_CHILD_RULES = [
  { action: 'question', resource: '*', effect: 'deny' },
  { action: 'openchamber_secret', resource: '*', effect: 'deny' },
  { action: REPORT_TOOL, resource: '*', effect: 'allow' },
];
const instructions = `The user does not interact with this session. Your parent agent started it as part of its own work and can reply with a follow-up message.

The assignment is yours to finish. Decide what it leaves open the way its outcome points: the approach, the order, how to prove it, a defect you meet on the way. Name each choice that matters in your report, so your parent can see what you settled. A question costs your parent a turn and costs you the wait, so keep it for a real fork: a choice your parent or the user would judge differently from you, or one your assignment says is not yours.

For such a question, go on with everything that does not depend on the answer, then put the question in plain text in your answer, call ${REPORT_TOOL} with state "needs-decision" and the question, and end your turn. Do not use tools that wait for an answer, and do not draw openui-lang blocks with buttons or choices.

When an action is refused, do not get it done another way: say in your answer what was refused and why the work needs it.

session.list {peers:true} lists the other sessions your parent agent runs. Settle shared files, branches or machines with one of them directly through session.send.

What you start must wake you: run a long command as a background command of your shell tool, or use wait.start. A process you detach yourself (nohup, &, tmux) wakes nobody when it ends.

${OPERATOR_CHILD_STATUS_NOTE}`;

type Place = Parameters<typeof API.remoteChildPlaceNote>[0];
type Options = API.CreateSessionOptions;
type Rules = typeof OPERATOR_CHILD_RULES;
const strip = binding<(permissions: SessionCreateInput['permissions'], own: Rules) =>
  ReturnType<typeof API.withoutOperatorChildRules>>('core.stripChildRules');
export const withoutOperatorChildRules: typeof API.withoutOperatorChildRules = permissions => strip(permissions, OPERATOR_CHILD_RULES);
export const operatorChildMetadata: typeof API.operatorChildMetadata = parentID => ({ kind: OPERATOR_CHILD_KIND, parentID });
const prepare = binding<(options: Options, rules: Rules, child: typeof operatorChildMetadata, kind: string) =>
  { input: SessionCreateInput; owner?: string; place?: Place }>('core.createSessionInput');
export const remoteChildPlaceNote: typeof API.remoteChildPlaceNote = ({ directory, hubLabel }) =>
  `Your working directory on this computer is ${JSON.stringify(directory)}. Work there and resolve relative paths from that directory. The agent that started you runs on ${hubLabel.trim() || 'another computer'}. Hub paths, including /nodes/ directory keys, are not local paths here; find the corresponding files under your working directory.`;

async function admit(client: Options['client'], sessionID: string, parentSessionID: string | null, place?: Place | null) {
  const source = OPERATOR_CHILD_NOTE_SOURCE;
  const metadata: Record<string, string> = parentSessionID === null ? { source } : { source, parentSessionID };
  try {
    const lines = parentSessionID === null ? [] : [instructions];
    if (place) lines.push(remoteChildPlaceNote(place));
    await client.session.synthetic({
      sessionID, text: lines.join('\n\n'), description: "Part of another session's work", metadata, resume: false,
    });
  } catch (error) {
    const detail = parentSessionID === null ? 'where it works' : 'that the user does not interact with it';
    const message = hasProperties(error) && hasMessage(error) ? error.message : undefined;
    console.warn(`[OpenChamberSessions] could not tell ${sessionID} ${detail}:`, message ?? error);
  }
}
export const admitOperatorChildNote: typeof API.admitOperatorChildNote = (client, id, parent, place = null) =>
  admit(client, id, parent, place);
export const createSession: typeof API.createSession = async options => {
  const { input, owner, place } = prepare(options, OPERATOR_CHILD_RULES, operatorChildMetadata, OPERATOR_CHILD_KIND);
  const session = await options.client.session.create(input);
  const id = asNonEmptyString(session?.id);
  if (!id) throw new Error('failed to create session');
  if (options.operatorParentId) options.indexCreated?.(session);
  if (owner || place) await admit(options.client, id, owner ?? null, place);
  return id;
};
