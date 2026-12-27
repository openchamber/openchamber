import { REPORT_TOOL } from '../openchamber-control/actions.js';
import { OPERATOR_CHILD_KIND } from '../session-lineage.js';
import type { RemoteOwner } from '../session-lineage.js';
import { asNonEmptyString } from '../shared/guards.js';
import { hasMessage } from './contracts.js';
import type { OpenCodeClient, SessionCreateInput } from '@opencode/client';

export const OPERATOR_CHILD_NOTE_SOURCE = 'openchamber-operator-child';

export const OPERATOR_CHILD_RULES = [
  ...['question', 'openchamber_secret'].map((action) => ({ action, resource: '*', effect: 'deny' as const })),
  { action: REPORT_TOOL, resource: '*', effect: 'allow' as const },
];

export const OPERATOR_CHILD_STATUS_NOTE = [
  `End every turn by calling ${REPORT_TOOL}. With result delivery active, the owner may batch routine results. Decisions and failures bypass batching.`,
  '- done: the assignment is finished; what was done and the proof that it works. A finished step or a subagent\'s interim note is progress, and the wait you reported still stands.',
  '- waiting: only when something you started will wake you (a background shell command, a subagent, wait.start). Name it and say how many minutes it should take. When what you reported waiting for before has come or is no longer needed, add waitOver: true; otherwise that wait goes on with its first estimate, also across a question and its answer.',
  'Woken with nothing new while what you wait for still runs: end the turn at once, with no report and no other tool. Your wait stands, and every turn rereads your whole context.',
  'Run several builds or checks as one background command that exits when all have ended, so they wake you once. Ask a subagent to answer once, when its work is finished.',
  'At twice your first estimate stop polling: find out why it takes so long and report needs-decision or failed with the cause.',
  '- needs-decision: put the question in plain text in the report. With result delivery active, the report can wake the parent agent when your turn ends so it can reply.',
  '- failed: what stopped you.',
  'The parent reads the report: put everything it needs in it once, in the language of the assignment, brief and to the point. Then end the turn with one line. Never repeat or translate the report in your answer; long details go in a file the report names.',
  'A dev server or another process you keep for later is not something you wait for. Report your status while it runs and stop it when you no longer need it.',
].join('\n');

const OPERATOR_CHILD_NOTE = [
  'The user does not interact with this session. Your parent agent started it as part of its own work and can reply with a follow-up message.',
  `When you need a decision to proceed, ask your parent agent. Put the question in plain text in your answer, call ${REPORT_TOOL} with state "needs-decision" and the question, then end your turn. Do not use tools that wait for an answer, and do not draw openui-lang blocks with buttons or choices.`,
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
  client: OpenCodeClient;
  directory: string;
  title?: string;
  titleByUser?: boolean;
  startedByExtension?: string | null;
  operatorParentId?: string | null;
  remoteOwner?: RemoteOwner | null;
  remoteHubLabel?: string | null;
  chosenByAuto?: true;
  lead?: boolean;
  model?: { providerID: string; modelID: string } | null;
  variant?: string | null;
}

type MutableCreateInput = { -readonly [Key in keyof SessionCreateInput]: SessionCreateInput[Key] };
type SessionMetadata = NonNullable<SessionCreateInput['metadata']>;

export const createSession = async ({ client, directory, title, titleByUser = false, startedByExtension = null, operatorParentId = null, remoteOwner = null, remoteHubLabel = null, chosenByAuto, lead = false, model, variant }: CreateSessionOptions) => {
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
  if (lead) openchamberMetadata.lead = { at: Date.now() };
  if (Object.keys(openchamberMetadata).length > 0) input.metadata = { openchamber: openchamberMetadata };
  if (ownerId) input.permissions = OPERATOR_CHILD_RULES;
  const session = await client.session.create(input);
  const sessionID = asNonEmptyString(session?.id);
  if (!sessionID) throw new Error('failed to create session');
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
