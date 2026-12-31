import { binding } from './native.js';
import { announceCreated, readGoalRequest } from './session-creation.js';
import type { createSessionDirectories } from './session-directories.js';
import type { DispatchResult, SessionGoalRequest, createPromptDispatcher } from './session-dispatch.js';
import type { createSessionSelection } from './session-selection.js';
import { restoreAfterSend } from './lib/openchamber-sessions/archived-subsessions.js';
import { dispatchExistingPrompt } from './lib/openchamber-sessions/existing-prompt.js';
import { applyForkInheritance, listForkMessages } from './lib/openchamber-sessions/fork-inheritance.js';
import { assertOpenCodeDirectoryTrusted } from './lib/openchamber-sessions/opencode-client.js';
import type { SessionClient } from './lib/openchamber-sessions/opencode-client-contract.js';
import { resolveRequestedModel } from './lib/openchamber-sessions/requested-model.js';
import { readSessionTitle } from './lib/openchamber-sessions/session-title.js';
import { OpenChamberControlError, controlErrorFields } from './lib/openchamber-control/error.js';
import { CHATS_SCOPE_PUBLIC_ID } from './lib/scheduled-tasks/chats-scope.js';
import { readObjective, writeObjective } from './lib/session-goal/objectives.js';
import { asNonEmptyString } from './lib/shared/guards.js';
import type * as API from '../contracts/lib/openchamber-sessions/routes.js';
import type { MetadataDecider, SessionMetadata } from '../contracts/lib/openchamber-sessions/session-metadata-store.js';

type Action = API.ExistingResult['action'];
interface Options extends Pick<API.SessionServiceDependencies, 'isOpenCodeDirectoryTrusted' | 'waitForOpenCodeReady' | 'emitSessionCreatedEvent'> {
  clientFor: (directory?: string) => SessionClient;
  directories: ReturnType<typeof createSessionDirectories>;
  selection: ReturnType<typeof createSessionSelection>;
  dispatchPrompt: ReturnType<typeof createPromptDispatcher>;
  sessionArchive: Parameters<typeof restoreAfterSend>[1];
  writeMetadata: (sessionID: string, patch: SessionMetadata, directory: string) => Promise<SessionMetadata>;
  updateMetadata: (sessionID: string, decide: MetadataDecider, directory: string) => Promise<{ metadata: SessionMetadata }>;
}
interface ExistingRecord {
  action: Action;
  sessionId: string;
  sourceSessionID: string;
  directory: string;
  dispatch: DispatchResult;
  goal: SessionGoalRequest;
  title: string | null;
  resumedOwnWork: boolean;
  baselineAssistantMessageId: string | null;
  baselineIdleRecordId: string | null | undefined;
}
const existingResult = binding<(record: ExistingRecord) => API.ExistingResult>('sessionRoutes.existing');

export const createSessionContinuation = ({
  isOpenCodeDirectoryTrusted = null, waitForOpenCodeReady, emitSessionCreatedEvent, clientFor, directories, selection,
  dispatchPrompt, sessionArchive, writeMetadata, updateMetadata,
}: Options) => {
  const fork = async (client: SessionClient, sourceSessionID: string, directory: string, before: string | null) => {
    const session = await client.session.fork(before ? { sessionID: sourceSessionID, before } : { sessionID: sourceSessionID });
    if (!asNonEmptyString(session?.id)) throw new Error('failed to fork session');
    return { session, inherit: () => applyForkInheritance({
      sourceSessionID, fork: session, readObjective, writeObjective,
      writeMetadata: (id, patch) => writeMetadata(id, patch, directory),
      writePermissions: (id, permissions) => client.session.update({ sessionID: id, permissions }),
      readMessages: id => listForkMessages(client, id),
      updatePins: async (id, decide) => { await updateMetadata(id, decide, directory); },
    }) };
  };

  return async (action: Action, session: string | undefined, payload: API.SessionPayload | null = {},
    sender: string | null = null, beforePrompt?: (sessionId: string) => void) => {
    const sourceSessionID = asNonEmptyString(session);
    if (payload === null) throw new TypeError("Cannot read properties of null (reading 'prompt')");
    const prompt = asNonEmptyString(payload.prompt);
    if (!sourceSessionID) throw new OpenChamberControlError('sessionId is required', 400);
    if (!prompt) throw new OpenChamberControlError('prompt is required', 400);
    const goal = readGoalRequest(payload, prompt);
    const requestedModel = resolveRequestedModel(payload);
    const requestedAgent = asNonEmptyString(payload.agent);
    const requestedVariant = asNonEmptyString(payload.variant);
    let sessionID = sourceSessionID;
    let directory: string | null = null;
    try {
      const located = await directories.resolve(payload);
      if (!located.ok) throw new OpenChamberControlError(located.error, located.status || 400);
      directory = located.directory;
      await assertOpenCodeDirectoryTrusted(directory, isOpenCodeDirectoryTrusted);
      if (waitForOpenCodeReady) await waitForOpenCodeReady(10_000, 250);
      await selection.validate({ directory, requestedModel, requestedAgent, requestedVariant });
      const client = clientFor(directory);
      let forkTitle: string | null = null;
      if (action === 'fork') {
        const forked = await fork(client, sourceSessionID, directory, asNonEmptyString(payload.messageId));
        sessionID = forked.session.id;
        forkTitle = asNonEmptyString(forked.session.title);
        await forked.inherit();
      }
      const { dispatch, baselineAssistantMessageId, baselineIdleRecordId } = await dispatchExistingPrompt(dispatchPrompt, beforePrompt, {
        client, sessionID, directory, projectId: located.chats ? CHATS_SCOPE_PUBLIC_ID : located.projectId, prompt, goalInput: goal,
        requestedModel, requestedAgent, requestedVariant, reuseSessionSelection: true, clearResponseStyle: action === 'fork',
        promptedBySessionId: asNonEmptyString(payload.promptedBySessionId),
      });
      const resumedOwnWork = action === 'send' && dispatch.promptDispatched
        && await restoreAfterSend(client, sessionArchive, sessionID, sender);
      const title = action === 'fork' ? forkTitle : await readSessionTitle(client, sessionID);
      const result = existingResult({
        action, sessionId: sessionID, sourceSessionID, directory, dispatch, goal, title, resumedOwnWork,
        baselineAssistantMessageId, baselineIdleRecordId,
      });
      if (action === 'fork') {
        announceCreated(emitSessionCreatedEvent, { sessionId: sessionID, directory, sourceSessionID, title, prompted: true, dispatch, goal });
      }
      return result;
    } catch (error) {
      const fields = controlErrorFields(error);
      const forked = sessionID !== sourceSessionID;
      const partial = forked || fields?.goalConfigured === true;
      const message = error instanceof Error ? error.message : `Failed to ${action} session`;
      throw new OpenChamberControlError(message, Number(fields?.statusCode) || 500, partial
        ? { partial, partialAction: forked ? 'fork-created' : 'goal-configured', sessionId: sessionID, directory } : {});
    }
  };
};
