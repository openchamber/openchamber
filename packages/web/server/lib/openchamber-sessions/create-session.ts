import { REPORT_TOOL } from '../openchamber-control/actions.js';
import { childOwnerOf, OPERATOR_CHILD_KIND } from '../session-lineage.js';
import type { RemoteOwner } from '../session-lineage.js';
import { asNonEmptyString } from '../shared/guards.js';
import { hasMessage } from './contracts.js';
import type { OpenCodeClient, SessionCreateInput } from '@opencode/client';
import type { SessionClient } from './opencode-client-contract.js';
import type { MetadataDecider } from './session-metadata-store.js';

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

export const remoteChildMetadata = (remoteOwner: RemoteOwner) => ({ kind: OPERATOR_CHILD_KIND, remoteOwner: { ...remoteOwner } });

export async function detachRemoteSessionOwner(
  client: SessionClient,
  sessionID: string,
  owner: RemoteOwner,
  update: (decide: MetadataDecider) => Promise<{ changed: boolean }>,
) {
  const isSameOwner = (metadata: Parameters<MetadataDecider>[0]) => {
    const current = childOwnerOf({ metadata });
    return current?.kind === 'remote' && current.hub === owner.hub && current.sessionId === owner.sessionId;
  };
  const session = await client.session.get({ sessionID });
  if (!isSameOwner(session.metadata)) return;
  const inbox = await client.session.inbox.list({ sessionID });
  for (const item of inbox) {
    if (item.type === 'synthetic' && item.payload.metadata?.source === OPERATOR_CHILD_NOTE_SOURCE
      && item.payload.metadata?.parentSessionID === owner.sessionId) {
      await client.session.inbox.cancel({ sessionID, inboxID: item.id });
    }
  }
  await client.session.update({ sessionID, permissions: withoutOperatorChildRules(session.permissions) });
  const result = await update((current) => isSameOwner(current)
    ? { openchamber: { kind: null, remoteOwner: null, report: null } }
    : null).catch(async (error: Error) => {
    await client.session.update({ sessionID, permissions: session.permissions ?? [] });
    throw error;
  });
  if (!result.changed && isSameOwner((await client.session.get({ sessionID })).metadata)) {
    throw new Error('The failed launch still has its remote owner');
  }
}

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
  if (ownerId) await admitOperatorChildNote(client, sessionID, ownerId);
  return sessionID;
};

export const admitOperatorChildNote = async (client: OpenCodeClient, sessionID: string, parentSessionId: string) => {
  try {
    await client.session.synthetic({
      sessionID,
      text: OPERATOR_CHILD_NOTE,
      description: "Part of another session's work",
      metadata: { source: OPERATOR_CHILD_NOTE_SOURCE, parentSessionID: parentSessionId },
      resume: false,
    });
  } catch (error) {
    console.warn(`[OpenChamberSessions] could not tell ${sessionID} that the user does not interact with it:`, (hasMessage(error) ? error.message : undefined) ?? error);
  }
};
