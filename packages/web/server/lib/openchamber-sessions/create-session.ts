import { REPORT_TOOL } from '../openchamber-control/actions.js';
import { OPERATOR_CHILD_KIND } from '../session-lineage.js';
import type { RemoteOwner } from '../session-lineage.js';
import { asNonEmptyString } from '../shared/guards.js';
import { hasMessage } from './contracts.js';
import type { OpenCodeClient, SessionCreateInput, SessionInfo } from '@opencode/client';

export const OPERATOR_CHILD_NOTE_SOURCE = 'openchamber-operator-child';

export const OPERATOR_CHILD_RULES = [
  ...['question', 'openchamber_secret'].map((action) => ({ action, resource: '*', effect: 'deny' as const })),
  { action: REPORT_TOOL, resource: '*', effect: 'allow' as const },
];

export const OPERATOR_CHILD_STATUS_NOTE = [
  `End every turn by calling ${REPORT_TOOL}. The report is how your parent learns where the assignment stands, so its state has to be true of the whole assignment, not of this turn.`,
  '- done: the whole assignment is finished and nothing you started still runs; what was done and the proof that it works. A finished step, a passed check or a subagent\'s interim note is progress, not done: while part of the assignment is still ahead of you or still running, you are working or waiting.',
  '- waiting: only when something you started will wake you (a background shell command, a subagent, wait.start). Say in waitingFor what you wait for, and name it in waitingOn when you have its id. An estimate in minutes is optional and nothing depends on it: while what you wait for still runs nobody disturbs you, however long it takes. When what you reported waiting for has come or is no longer needed, add waitOver: true.',
  'Woken with nothing new while what you wait for still runs: end the turn at once, with no report and no other tool. Your wait stands, and every turn rereads your whole context.',
  'Run several builds or checks as one background command that exits when all have ended, so they wake you once. Ask a subagent to answer once, when its work is finished.',
  'When something you wait for looks stuck rather than slow, that is yours to look into: find the cause, and fix it or report failed with what you found.',
  '- needs-decision: the question in plain text, with the option you would take. Your parent is woken to answer it.',
  '- failed: what stopped you and what you tried.',
  'The parent reads the report: put everything it needs in it once, in the language of the assignment, brief and to the point. Then end the turn with one line. Never repeat or translate the report in your answer; long details go in a file the report names.',
  'A dev server or another process you keep for later is not something you wait for. Report your status while it runs and stop it when you no longer need it.',
].join('\n');

const OPERATOR_CHILD_NOTE = [
  'The user does not interact with this session. Your parent agent started it as part of its own work and can reply with a follow-up message.',
  'The assignment is yours to finish. Decide what it leaves open the way its outcome points: the approach, the order, how to prove it, a defect you meet on the way. Name each choice that matters in your report, so your parent can see what you settled. A question costs your parent a turn and costs you the wait, so keep it for a real fork: a choice your parent or the user would judge differently from you, or one your assignment says is not yours.',
  `For such a question, go on with everything that does not depend on the answer, then put the question in plain text in your answer, call ${REPORT_TOOL} with state "needs-decision" and the question, and end your turn. Do not use tools that wait for an answer, and do not draw openui-lang blocks with buttons or choices.`,
  'When an action is refused, do not get it done another way: say in your answer what was refused and why the work needs it.',
  'session.list {peers:true} lists the other sessions your parent agent runs. Settle shared files, branches or machines with one of them directly through session.send.',
  'What you start must wake you: run a long command as a background command of your shell tool, or use wait.start. A process you detach yourself (nohup, &, tmux) wakes nobody when it ends.',
  OPERATOR_CHILD_STATUS_NOTE,
].join('\n\n');

export const withoutOperatorChildRules = (permissions: SessionCreateInput['permissions']) => {
  const rules: NonNullable<SessionCreateInput['permissions']> = Array.isArray(permissions) ? permissions : [];
  return rules.filter((rule) => !OPERATOR_CHILD_RULES.some((own) => (
    rule?.action === own.action && rule?.resource === own.resource && rule?.effect === own.effect
  )));
};

export const operatorChildMetadata = (parentSessionId: string) => ({ kind: OPERATOR_CHILD_KIND, parentID: parentSessionId });

const remoteChildMetadata = ({ chosenByAuto, ...owner }: RemoteOwner) => {
  const remoteOwner: Omit<RemoteOwner, 'chosenByAuto'> & { chosenByAuto?: true } = { ...owner };
  if (chosenByAuto) remoteOwner.chosenByAuto = true;
  return { kind: OPERATOR_CHILD_KIND, remoteOwner };
};

export interface CreateSessionOptions {
  indexCreated?: ((session: SessionInfo) => void) | undefined;
  client: OpenCodeClient;
  directory: string;
  title?: string;
  titleByUser?: boolean;
  startedByExtension?: string | null;
  operatorParentId?: string | null;
  authority?: string | undefined;
  remoteOwner?: RemoteOwner | null;
  remoteHubLabel?: string | null;
  chosenByAuto?: true;
  lead?: boolean;
  model?: { providerID: string; modelID: string } | null;
  variant?: string | null;
}

type MutableCreateInput = { -readonly [Key in keyof SessionCreateInput]: SessionCreateInput[Key] };
type SessionMetadata = NonNullable<SessionCreateInput['metadata']>;

export const createSession = async ({ client, directory, title, titleByUser = false, startedByExtension = null, operatorParentId = null, authority, remoteOwner = null, remoteHubLabel = null, chosenByAuto, lead = false, model, variant, indexCreated }: CreateSessionOptions) => {
  const input: MutableCreateInput = { location: { directory } };
  if (model) {
    const selectedModel = { providerID: model.providerID, id: model.modelID };
    input.model = variant ? { ...selectedModel, variant } : selectedModel;
  }
  const ownerId = operatorParentId ?? remoteOwner?.sessionId ?? null;
  const openchamberMetadata: { -readonly [Key in keyof SessionMetadata]: SessionMetadata[Key] } = operatorParentId
    ? operatorChildMetadata(operatorParentId)
    : remoteOwner ? remoteChildMetadata(remoteOwner) : {};
  if (title) {
    input.title = title;
    if (titleByUser) openchamberMetadata.workTitle = { title, by: 'user' };
  }
  if (startedByExtension) openchamberMetadata.startedByExtension = startedByExtension;
  if (chosenByAuto) openchamberMetadata.chosenByAuto = true;
  if (ownerId && authority) openchamberMetadata.authority = authority;
  if (lead) openchamberMetadata.lead = { at: Date.now() };
  if (Object.keys(openchamberMetadata).length > 0) input.metadata = { openchamber: openchamberMetadata };
  if (ownerId) input.permissions = OPERATOR_CHILD_RULES;
  const session = await client.session.create(input);
  const sessionID = asNonEmptyString(session?.id);
  if (!sessionID) throw new Error('failed to create session');
  if (operatorParentId) indexCreated?.(session);
  if (ownerId) await admitOperatorChildNote(client, sessionID, ownerId, remoteOwner && !operatorParentId ? { directory, hubLabel: remoteOwner.hubLabel } : null);
  else if (remoteHubLabel !== null) await admitRemotePlaceNote(client, sessionID, { directory, hubLabel: remoteHubLabel });
  return sessionID;
};

export const remoteChildPlaceNote = ({ directory, hubLabel }: { directory: string; hubLabel: string }) => {
  const owner = hubLabel.trim() || 'another computer';
  return `Your working directory on this computer is ${JSON.stringify(directory)}. Work there and resolve relative paths from that directory. The agent that started you runs on ${owner}. Hub paths, including /nodes/ directory keys, are not local paths here; find the corresponding files under your working directory.`;
};

const admitRemotePlaceNote = async (client: OpenCodeClient, sessionID: string, place: { directory: string; hubLabel: string }) => {
  try {
    await client.session.synthetic({
      sessionID,
      text: remoteChildPlaceNote(place),
      description: "Part of another session's work",
      metadata: { source: OPERATOR_CHILD_NOTE_SOURCE },
      resume: false,
    });
  } catch (error) {
    console.warn(`[OpenChamberSessions] could not tell ${sessionID} where it works:`, (hasMessage(error) ? error.message : undefined) ?? error);
  }
};

export const admitOperatorChildNote = async (client: OpenCodeClient, sessionID: string, parentSessionId: string, remotePlace: { directory: string; hubLabel: string } | null = null) => {
  try {
    await client.session.synthetic({
      sessionID,
      text: remotePlace ? `${OPERATOR_CHILD_NOTE}\n\n${remoteChildPlaceNote(remotePlace)}` : OPERATOR_CHILD_NOTE,
      description: "Part of another session's work",
      metadata: { source: OPERATOR_CHILD_NOTE_SOURCE, parentSessionID: parentSessionId },
      resume: false,
    });
  } catch (error) {
    console.warn(`[OpenChamberSessions] could not tell ${sessionID} that the user does not interact with it:`, (hasMessage(error) ? error.message : undefined) ?? error);
  }
};
