import { isCommandNotFoundError } from '@opencode/client';
import type { SessionPromptInput, SessionSwitchModelInput } from '@opencode/client';
import type { Selection, SelectionInput, createSessionSelection } from './session-selection.js';
import type { ModelSelection } from './lib/openchamber-sessions/catalog-models.js';
import { readCommandPosition } from './lib/openchamber-sessions/command-position.js';
import { readPromptOrigin } from './lib/openchamber-sessions/session-title.js';
import type { SessionClient } from './lib/openchamber-sessions/opencode-client-contract.js';
import { OpenChamberControlError, controlErrorFields } from './lib/openchamber-control/error.js';
import { AUTO_MODEL_REF, isAutoModel } from './lib/routing/defaults.js';
import { parseScheduledCommandPrompt } from './lib/scheduled-tasks/runtime.js';
import { buildGoalIntroText, createSessionGoal } from './lib/session-goal/create.js';
import type { CreatedSessionGoal } from './lib/session-goal/create.js';
import { asNonEmptyString, hasProperties } from './lib/shared/guards.js';
import { expandSnippets } from './lib/snippets/snippets.js';
import type { InitialPromptResult } from '../contracts/lib/openchamber-sessions/initial-prompt.js';
import type { SessionServiceDependencies } from '../contracts/lib/openchamber-sessions/routes.js';

export interface SessionGoalRequest { ok: true; enabled: boolean; tokenBudget: number | null }
export interface DispatchInput extends SelectionInput {
  sessionID: string;
  prompt: string;
  goalInput: SessionGoalRequest;
  clearResponseStyle?: boolean;
  promptedBySessionId?: string | null;
}
export interface DispatchResult extends Selection, InitialPromptResult { model: ModelSelection }
interface Options extends Pick<SessionServiceDependencies, 'resolveAutoSelection' | 'sessionKnowledgeRuntime'> {
  createGoal: typeof createSessionGoal | undefined;
  select: ReturnType<typeof createSessionSelection>['select'];
  storeGoal: (sessionID: string, directory: string, goal: CreatedSessionGoal) => Promise<void>;
}
type PromptInput = { -readonly [Key in keyof SessionPromptInput]: SessionPromptInput[Key] };
type SwitchModel = { -readonly [Key in keyof SessionSwitchModelInput['model']]: SessionSwitchModelInput['model'][Key] };

const reasonOf = (cause: unknown) => controlErrorFields(cause)?.message || cause;

async function applySelection(client: SessionClient, sessionID: string, { model, agent, variant }: DispatchedSelection) {
  const selected: SwitchModel = { id: model.modelID, providerID: model.providerID };
  if (variant) selected.variant = variant;
  await client.session.switchModel({ sessionID, model: selected });
  if (agent) await client.session.switchAgent({ sessionID, agent });
}
type DispatchedSelection = Pick<DispatchResult, 'model' | 'agent' | 'variant'>;

export const createPromptDispatcher = ({ select, resolveAutoSelection, createGoal, storeGoal, sessionKnowledgeRuntime }: Options) => {
  const route = async (selected: DispatchedSelection, sessionId: string, directory: string, requestText: string) => {
    if (!isAutoModel(selected.model)) return selected;
    if (!resolveAutoSelection) throw new OpenChamberControlError('Auto routing is not available on this server. Choose a model.', 400);
    const agent = selected.agent ?? null;
    const routed = await resolveAutoSelection({ sessionId, directory, model: AUTO_MODEL_REF, agent, requestText });
    if (routed === null) throw new TypeError("Cannot read properties of null (reading 'model')");
    const { providerID, id: modelID, variant } = routed.model;
    return { model: { providerID, modelID }, variant: variant ?? undefined, agent: routed.agent || selected.agent };
  };

  const syncKnowledge = async (client: SessionClient, sessionID: string, clearResponseStyle: boolean) => {
    if (!sessionKnowledgeRuntime) return;
    try {
      const session = await client.session.get({ sessionID });
      const directory = asNonEmptyString(session?.location?.directory);
      if (!directory) return;
      if (clearResponseStyle) await sessionKnowledgeRuntime.sync(sessionID, directory, '');
      else await sessionKnowledgeRuntime.sync(sessionID, directory);
    } catch (error) {
      console.warn('[OpenChamberSessions] Failed to read session directory for knowledge sync:', reasonOf(error));
    }
  };

  const runCommand = async (client: SessionClient, sessionID: string, command: ReturnType<typeof parseScheduledCommandPrompt>) => {
    if (!command) return null;
    const commandPosition = await readCommandPosition(client, sessionID);
    try {
      await client.session.command({ sessionID, name: command.command, text: command.arguments || '' });
      return commandPosition ? { commandPosition } : {};
    } catch (error) {
      if (!isCommandNotFoundError(error)) throw error;
      return null;
    }
  };

  const deliver = async (input: DispatchInput, selected: DispatchedSelection, text: string): Promise<DispatchResult> => {
    const { client, sessionID, prompt, goalInput, promptedBySessionId } = input;
    const command = parseScheduledCommandPrompt(prompt);
    await applySelection(client, sessionID, selected);
    await syncKnowledge(client, sessionID, input.clearResponseStyle ?? true);
    const sent = await runCommand(client, sessionID, command);
    if (sent) return { ...selected, promptDispatched: true, dispatchedAsCommand: true, ...sent };
    const message: PromptInput = { sessionID, text };
    if (promptedBySessionId) {
      const { title, ...origin } = await readPromptOrigin(client, promptedBySessionId);
      message.metadata = { openchamber: { promptedBy: title ? { ...origin, title } : origin } };
    }
    const assignmentId = asNonEmptyString((await client.session.prompt(message))?.id);
    if (!assignmentId) {
      const promptError = 'OpenCode accepted the prompt but returned no queued message';
      return { ...selected, promptDispatched: false, dispatchedAsCommand: false, promptError };
    }
    if (goalInput.enabled) {
      try {
        await client.session.synthetic({ sessionID, text: buildGoalIntroText(goalInput.tokenBudget), resume: false });
      } catch (error) {
        console.warn('[OpenChamberSessions] Failed to write goal intro:', reasonOf(error));
      }
    }
    return { ...selected, promptDispatched: true, dispatchedAsCommand: false, assignmentId };
  };

  return async (input: DispatchInput): Promise<DispatchResult> => {
    const { sessionID, directory, prompt, goalInput } = input;
    const chosen = await select(input);
    const text = expandSnippets(prompt, directory);
    const selected = await route(chosen, sessionID, directory, text);
    if (!goalInput.enabled) return deliver(input, selected, text);
    const { providerID, modelID } = selected.model;
    await (createGoal || createSessionGoal)({
      sessionID, directory, objective: text, tokenBudget: goalInput.tokenBudget, providerID, modelID,
      onWarning: (message, cause) => console.warn(`[OpenChamberSessions] ${message}:`, reasonOf(cause)),
      persistSessionGoal: storeGoal,
    });
    try {
      return await deliver(input, selected, text);
    } catch (error) {
      if (hasProperties(error)) Object.assign(error, { goalConfigured: true });
      throw error;
    }
  };
};
