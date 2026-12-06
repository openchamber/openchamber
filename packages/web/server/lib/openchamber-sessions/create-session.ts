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
  `End every turn by calling ${REPORT_TOOL}, because that agent acts on the state you give: it is woken for a result or a question and left alone while you wait.`,
  '- done: what was done and the proof that it works.',
  '- waiting: only when something you started will wake you (a background shell command, a subagent, wait.start). Name it and say how many minutes it should take.',
  '- needs-decision: the question in plain text, because your answer is the only way to ask.',
  '- failed: what stopped you.',
  'Keep the report brief and to the point; put full details in your answer.',
  'A dev server or another process you keep for later is not something you wait for: your report goes out whether or not it runs, so stop it when you no longer need it.',
].join('\n');

const OPERATOR_CHILD_NOTE = [
  'The user does not interact with this session. Another agent started it as part of its own work, and your final answer goes to that agent, not to the user.',
  'Nobody answers questions here. When you need a decision, state the question in plain text in your answer and end your turn: do not use tools that wait for an answer, and do not draw openui-lang blocks with buttons or choices.',
  'When an action is refused, do not get it done another way: say in your answer what was refused and why the work needs it.',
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

const remoteChildMetadata = (remoteOwner: RemoteOwner) => ({ kind: OPERATOR_CHILD_KIND, remoteOwner: { ...remoteOwner } });

export interface CreateSessionOptions {
  client: OpenCodeClient;
  directory: string;
  title?: string;
  titleByUser?: boolean;
  startedByExtension?: string | null;
  operatorParentId?: string | null;
  remoteOwner?: RemoteOwner | null;
  lead?: boolean;
  model?: { providerID: string; modelID: string } | null;
  variant?: string | null;
}

type MutableCreateInput = { -readonly [Key in keyof SessionCreateInput]: SessionCreateInput[Key] };
type SessionMetadata = NonNullable<SessionCreateInput['metadata']>;

export const createSession = async ({ client, directory, title, titleByUser = false, startedByExtension = null, operatorParentId = null, remoteOwner = null, lead = false, model, variant }: CreateSessionOptions) => {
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
  if (lead) openchamberMetadata.lead = { at: Date.now() };
  if (Object.keys(openchamberMetadata).length > 0) input.metadata = { openchamber: openchamberMetadata };
  if (ownerId) input.permissions = OPERATOR_CHILD_RULES;
  const session = await client.session.create(input);
  const sessionID = asNonEmptyString(session?.id);
  if (!sessionID) throw new Error('failed to create session');
  if (ownerId) await admitOperatorChildNote(client, sessionID, ownerId, remoteOwner && !operatorParentId ? { directory, hubLabel: remoteOwner.hubLabel } : null);
  return sessionID;
};

export const remoteChildPlaceNote = ({ directory, hubLabel }: { directory: string; hubLabel: string }) => {
  const owner = hubLabel.trim() || 'another computer';
  return `You run on a different computer from the agent that started you, which works on ${owner}. Your project folder here is ${directory}: work there. A path that agent names is a path on ${owner} and does not exist here; find the same file under your folder instead.`;
};

export const admitRemotePlaceNote = async (client: OpenCodeClient, sessionID: string, place: { directory: string; hubLabel: string }) => {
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
