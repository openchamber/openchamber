import { binding } from './native.js';
import type { ModelSelection } from './lib/openchamber-sessions/catalog-models.js';
import { createSession } from './lib/openchamber-sessions/create-session.js';
import { dispatchInitialPrompt } from './lib/openchamber-sessions/initial-prompt.js';
import { assertOpenCodeDirectoryTrusted } from './lib/openchamber-sessions/opencode-client.js';
import type { SessionClient } from './lib/openchamber-sessions/opencode-client-contract.js';
import { EMPTY_SESSION_AUTO_ERROR, assertEmptySessionModel, resolveRequestedModel } from './lib/openchamber-sessions/requested-model.js';
import { assertExistingBranchAvailable, resolvePullRequestInput, resolveWorktreeInputIn, worktreeFields } from './lib/openchamber-sessions/worktree-input.js';
import type { createStartDirectoryResolver } from './lib/openchamber-sessions/worktree-start-directory.js';
import type { createWorktreeBootstrapWaiter } from './lib/openchamber-sessions/worktree-bootstrap-wait.js';
import { OpenChamberControlError, asControlError } from './lib/openchamber-control/error.js';
import { isAutoModel } from './lib/routing/defaults.js';
import { CHATS_SCOPE_PUBLIC_ID } from './lib/scheduled-tasks/chats-scope.js';
import { asNonEmptyString } from './lib/shared/guards.js';
import { NO_WORKTREE_SETUP } from './session-directories.js';
import type { ResolvedDirectory, createSessionDirectories } from './session-directories.js';
import type { SessionGoalRequest, createPromptDispatcher } from './session-dispatch.js';
import type { Selection, createSessionSelection } from './session-selection.js';
import type * as API from '../contracts/lib/openchamber-sessions/routes.js';
import type { InitialPromptResult } from '../contracts/lib/openchamber-sessions/initial-prompt.js';
import type { StartDirectoryResult } from '../contracts/lib/openchamber-sessions/worktree-start-directory.js';
import type { SessionMoveWorktree } from '../contracts/lib/openchamber-sessions/worktree-move.js';

type Dependencies = API.SessionServiceDependencies;
type Create = ReturnType<typeof API.createOpenChamberSessionService>['create'];
type CreateOptions = NonNullable<Parameters<Create>[1]>;
type CreateInput = Parameters<typeof createSession>[0];
type GitDependency = 'createWorktree' | 'isExistingBranchAvailableLocally' | 'resolveWorktreeTopLevel';
interface Options extends Omit<Dependencies, GitDependency>, Required<Pick<Dependencies, GitDependency>> {
  clientFor: (directory?: string) => SessionClient;
  directories: ReturnType<typeof createSessionDirectories>;
  selection: ReturnType<typeof createSessionSelection>;
  dispatchPrompt: ReturnType<typeof createPromptDispatcher>;
  resolveStartDirectory: ReturnType<typeof createStartDirectoryResolver>;
  waitForBootstrap: ReturnType<typeof createWorktreeBootstrapWaiter>;
}
interface CreatedRecord {
  sessionId: string;
  directory: string;
  projectId: string | undefined;
  title: string | null;
  worktree: SessionMoveWorktree | null;
  prompted: boolean;
  dispatch: Selection & InitialPromptResult;
  goal: SessionGoalRequest;
  startDirectoryFallback: StartDirectoryResult['fallback'];
  untrustedSkipped: string[];
  lead: boolean;
}
export type CreatedEventRecord = Pick<CreatedRecord, 'sessionId' | 'directory' | 'title' | 'prompted' | 'dispatch' | 'goal'>
  & Partial<Pick<CreatedRecord, 'projectId' | 'worktree'>> & { sourceSessionID?: string };
type Located = Extract<ResolvedDirectory, { ok: true }>;

const goalRequest = binding<(payload: API.SessionPayload, prompt: string | null) => SessionGoalRequest | { ok: false; error: string }>('sessionRoutes.goal');
const createdResult = binding<(record: CreatedRecord) => API.CreateResult>('sessionRoutes.created');
const createdEvent = binding<(record: CreatedEventRecord, at: number) => API.SessionCreatedEvent>('sessionRoutes.createdEvent');

export function readGoalRequest(payload: API.SessionPayload, prompt: string | null) {
  const goal = goalRequest(payload, prompt);
  if (!goal.ok) throw new OpenChamberControlError(goal.error, 400);
  return goal;
}
export function announceCreated(emit: Dependencies['emitSessionCreatedEvent'], record: CreatedEventRecord) {
  try {
    emit?.(createdEvent(record, Date.now()));
  } catch {
    return;
  }
}
export const canBootstrap = ({ hydrateWorktreeCheckout, worktreeBootstrapStore: store }: Pick<Dependencies, 'hydrateWorktreeCheckout' | 'worktreeBootstrapStore'>) =>
  hydrateWorktreeCheckout instanceof Function && store?.read instanceof Function && store?.write instanceof Function;

export const createSessionCreator = (options: Options): Create => {
  const {
    chatsScope, validateDirectoryPath, isOpenCodeDirectoryTrusted = null, waitForOpenCodeReady, emitSessionCreatedEvent, indexCreated,
    worktreeBootstrapStore, hydrateWorktreeCheckout, createChangeRequestWorktree, createWorktree, isExistingBranchAvailableLocally,
    resolveWorktreeTopLevel, clientFor, directories, selection, dispatchPrompt, resolveStartDirectory, waitForBootstrap,
  } = options;

  const locate = async (payload: API.SessionPayload): Promise<Located> => {
    if (payload.projectId !== CHATS_SCOPE_PUBLIC_ID) {
      const found = await directories.resolve(payload);
      if (!found.ok) throw new OpenChamberControlError(found.error, found.status || 400);
      return found;
    }
    const checked = await validateDirectoryPath(asNonEmptyString(payload.directory));
    if (!checked.ok) throw new OpenChamberControlError(checked.error, 400);
    return { ...checked, chats: true };
  };

  const makeWorktree = async (
    directory: string,
    pullRequest: ReturnType<typeof resolvePullRequestInput>,
    input: Awaited<ReturnType<typeof resolveWorktreeInputIn>>,
    { startCommand, createCommand }: typeof NO_WORKTREE_SETUP,
  ): Promise<SessionMoveWorktree | null> => {
    const setup = { ...(startCommand && { startCommand }), ...(createCommand && { createCommand }) };
    if (pullRequest) {
      const storeReady = worktreeBootstrapStore?.read instanceof Function && worktreeBootstrapStore?.write instanceof Function;
      if (!(createChangeRequestWorktree instanceof Function) || !storeReady) {
        throw new OpenChamberControlError('Worktrees from pull requests are not available here', 501);
      }
      try {
        return await createChangeRequestWorktree({ directory, ...pullRequest, ...setup });
      } catch (error) {
        throw asControlError(error, `Failed to create a worktree from pull request ${pullRequest.number}`);
      }
    }
    if (!input) return null;
    if (!canBootstrap(options)) throw new OpenChamberControlError('Worktree checkout bootstrap is not available', 501);
    if (input.existingBranch) await assertExistingBranchAvailable(isExistingBranchAvailableLocally, directory, input.existingBranch);
    return createWorktree(directory, { ...input, ...setup }, {
      bootstrapStore: worktreeBootstrapStore,
      hydrateCheckout: ({ directory: checkout, parentRemoteName }) =>
        hydrateWorktreeCheckout({ directory: checkout, parentDirectory: directory, parentRemoteName }),
    });
  };

  const createIn = async (payload: API.SessionPayload, settings: CreateOptions, onCreated: () => void) => {
    const { titleByUser = false, startedByExtension = null, operatorParentId = null, authority, remoteOwner = null, remoteHubLabel = null,
      chosenByAuto, lead = false, beforePrompt } = settings;
    const title = asNonEmptyString(payload.title);
    const prompt = asNonEmptyString(payload.prompt);
    const goal = readGoalRequest(payload, prompt);
    const model = resolveRequestedModel(payload);
    const agent = asNonEmptyString(payload.agent);
    const variant = asNonEmptyString(payload.variant);
    if (!prompt) assertEmptySessionModel(payload, model);

    const located = await locate(payload);
    const pullRequest = resolvePullRequestInput(payload);
    const worktreeInput = pullRequest ? null : await resolveWorktreeInputIn(payload, located.directory);
    if (payload.worktree && !worktreeInput && !pullRequest && !asNonEmptyString(worktreeFields(payload)?.name)) {
      throw new OpenChamberControlError('worktree.name is required when worktree is provided', 400);
    }
    await assertOpenCodeDirectoryTrusted(located.directory, isOpenCodeDirectoryTrusted);
    if (waitForOpenCodeReady) await waitForOpenCodeReady(10_000, 250);

    const makesWorktree = Boolean(pullRequest || worktreeInput);
    const verifyPrompted = prompt !== null && model !== null && !isAutoModel(model);
    let checked: ModelSelection | null = null;
    if ((prompt || model) && (!verifyPrompted || makesWorktree)) {
      checked = await selection.validate({
        directory: located.directory, requestedModel: model, requestedAgent: prompt ? agent : null,
        requestedVariant: variant, requireModelMatch: !prompt,
      });
    }
    const setup = makesWorktree ? await directories.worktreeSetupFor(located.directory) : NO_WORKTREE_SETUP;
    const worktree = await makeWorktree(located.directory, pullRequest, worktreeInput, setup);
    const projectId = located.chats ? CHATS_SCOPE_PUBLIC_ID : located.projectId;
    let directory = worktree?.path ?? located.directory;
    let startDirectoryFallback: StartDirectoryResult['fallback'] = null;
    let client;
    let selected: Selection = { model: prompt ? model : checked, agent, variant };
    try {
      const checkout = worktree?.path || (await resolveWorktreeTopLevel(directory))?.root || directory;
      const { setupStillRunning } = await waitForBootstrap({ directory: checkout, bootstrapStore: worktreeBootstrapStore });
      if (worktree) {
        const start = await resolveStartDirectory({ projectPath: located.projectPath ?? located.directory, worktreeRoot: worktree.path });
        ({ directory, fallback: startDirectoryFallback } = start);
      }
      if (setupStillRunning) {
        throw new OpenChamberControlError(`The project's setup commands are still running in ${checkout}, so no session started there. Retry in that folder once they finish`, 503);
      }
      if (directory !== located.directory) await assertOpenCodeDirectoryTrusted(directory, isOpenCodeDirectoryTrusted);
      client = clientFor(directory);
      const requestedModel = verifyPrompted ? await selection.validate({
        directory, requestedModel: model, requestedAgent: worktree ? null : agent,
        requestedVariant: variant, requireModelMatch: true, retryEmpty: true,
      }) : model;
      if (prompt || (variant && !model)) {
        selected = await selection.select({ client, directory, projectId, requestedModel, requestedAgent: agent, requestedVariant: variant });
      }
      if (!prompt && isAutoModel(selected.model)) throw new OpenChamberControlError(EMPTY_SESSION_AUTO_ERROR, 400);
      if (!prompt && selected.model && (worktree || !model)) {
        selected.model = await selection.validate({
          directory, requestedModel: model ?? selected.model, requestedAgent: null, requestedVariant: variant, requireModelMatch: true,
        });
      }
    } catch (error) {
      if (!worktree) throw error;
      const { message, statusCode } = asControlError(error, 'Session creation prerequisites failed');
      throw new OpenChamberControlError(message, statusCode, { partial: true, partialAction: 'worktree-created', directory });
    }

    const input: CreateInput = {
      client, directory, titleByUser, startedByExtension, operatorParentId, authority, remoteOwner, remoteHubLabel, lead, indexCreated,
    };
    if (chosenByAuto) input.chosenByAuto = true;
    if (!prompt) Object.assign(input, { model: selected.model, variant: selected.variant ?? null });
    if (title) input.title = title;
    const sessionID = await createSession(input);
    onCreated();
    const dispatch = await dispatchInitialPrompt(selected, beforePrompt && (() => beforePrompt(sessionID)), prompt ? () => dispatchPrompt({
      client, sessionID, directory, projectId, prompt, goalInput: goal,
      requestedModel: selected.model, requestedAgent: selected.agent, requestedVariant: selected.variant,
      promptedBySessionId: asNonEmptyString(payload.promptedBySessionId),
    }) : undefined);
    const record: CreatedRecord = {
      sessionId: sessionID, directory, projectId: located.projectId, title, worktree, prompted: prompt !== null, dispatch, goal,
      startDirectoryFallback, untrustedSkipped: setup.untrustedSkipped, lead,
    };
    const result = createdResult(record);
    announceCreated(emitSessionCreatedEvent, record);
    return result;
  };

  return async (payload = {}, settings = {}) => {
    const projectId = asNonEmptyString(payload.projectId) || asNonEmptyString(payload.projectID);
    if (projectId !== CHATS_SCOPE_PUBLIC_ID) return createIn(payload, settings, () => undefined);
    if (asNonEmptyString(payload.directory)) throw new OpenChamberControlError('Provide only one of projectId or directory', 400);
    if (payload.worktree !== undefined || payload.pullRequest !== undefined) {
      throw new OpenChamberControlError('Chats cannot create a worktree; choose a project', 400);
    }
    if (!chatsScope) throw new OpenChamberControlError('Chats are not available on this server', 503);
    const directory = await chatsScope.createChatDirectory();
    let created = false;
    try {
      return await createIn({ ...payload, projectId: CHATS_SCOPE_PUBLIC_ID, directory }, settings, () => { created = true; });
    } finally {
      if (!created) await chatsScope.discardChatDirectory(directory);
    }
  };
};
