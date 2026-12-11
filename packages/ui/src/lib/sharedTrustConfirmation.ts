
import { fetchProjectSetup, getProjectSetup, updateProjectSetup, type ProjectRef, type ProjectSetup } from './openchamberConfig';
import { captureRuntimeInstance, subscribeRuntimeEndpointChanged } from './runtime-switch';
import { WorktreeKeepStoppedError } from './worktrees/worktreeRemovalFlow';

export type SharedTrustChoice = 'trust' | 'skip' | 'cancel';

type SharedTrustDismissChoice = Exclude<SharedTrustChoice, 'trust'>;

type SharedTrustRunsIn = 'machine' | 'space';

type PendingSharedTrustRequest = {
  project: ProjectRef;
  sharedPath: string;
  runsIn: SharedTrustRunsIn;
  dismissChoice: SharedTrustDismissChoice;
  awaitedAnswer: Promise<SharedTrustChoice> | null;
  setupCommands: string[];
  teardownCommands: string[];
  actions: Array<{ id: string; name: string; command: string }>;
  resolve: (choice: SharedTrustChoice) => void;
};

let pendingRequest: PendingSharedTrustRequest | null = null;
const pendingTeardownAnswers = new Map<string, { isCurrent: () => boolean; answer: Promise<SharedTrustChoice> }>();
const listeners = new Set<() => void>();

const emitChange = (): void => {
  for (const listener of listeners) listener();
};

export const getSharedTrustConfirmationSnapshot = (): PendingSharedTrustRequest | null => pendingRequest;

export const subscribeSharedTrustConfirmation = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const settleSharedTrustConfirmation = (choice: SharedTrustChoice): void => {
  const request = pendingRequest;
  pendingRequest = null;
  emitChange();
  request?.resolve(choice);
};

const askForTrust = async (
  project: ProjectRef,
  setup: ProjectSetup,
  runsIn: SharedTrustRunsIn,
  dismissChoice: SharedTrustDismissChoice,
  { teardown = false, isCurrent = () => true }: { teardown?: boolean; isCurrent?: () => boolean } = {},
): Promise<SharedTrustChoice> => {
  while (pendingRequest?.awaitedAnswer) {
    await pendingRequest.awaitedAnswer;
  }
  if (!isCurrent()) {
    return dismissChoice;
  }
  if (pendingRequest) {
    pendingRequest.resolve(pendingRequest.dismissChoice);
  }
  let resolve!: (choice: SharedTrustChoice) => void;
  const answer = new Promise<SharedTrustChoice>((settle) => { resolve = settle; });
  pendingRequest = {
    project,
    sharedPath: setup.shared.path,
    runsIn,
    dismissChoice,
    awaitedAnswer: teardown ? answer : null,
    setupCommands: setup.shared.setupWorktree,
    teardownCommands: setup.shared.teardownWorktree,
    actions: setup.shared.projectActions.map(({ id, name, command }) => ({ id, name, command })),
    resolve,
  };
  if (!teardown) {
    const stop = subscribeRuntimeEndpointChanged(() => queueMicrotask(() => { if (pendingRequest?.resolve === resolve && !isCurrent()) settleSharedTrustConfirmation(dismissChoice); }));
    void answer.finally(stop);
  }
  emitChange();
  return answer;
};

const answerSharedTrust = async (
  project: ProjectRef,
  setup: ProjectSetup,
  runsIn: SharedTrustRunsIn,
  dismissChoice: SharedTrustDismissChoice,
  options?: { teardown?: boolean; isCurrent?: () => boolean },
): Promise<SharedTrustChoice> => {
  if (setup.trust.trusted || setup.trust.hash === null) {
    return 'trust';
  }
  const choice = await askForTrust(project, setup, runsIn, dismissChoice, options);
  if (choice !== 'trust') {
    return choice;
  }
  if (options?.isCurrent?.() === false) {
    return dismissChoice;
  }
  const recorded = await updateProjectSetup(project, { sharedTrustHash: setup.trust.hash });
  if (!recorded) {
    console.warn('Failed to record the trust answer; the prompt will return next time.');
  }
  return choice;
};

export const ensureSharedSetupTrusted = async (project: ProjectRef, setup: ProjectSetup, runsIn: SharedTrustRunsIn = 'machine'): Promise<boolean> => {
  return (await answerSharedTrust(project, setup, runsIn, 'skip')) === 'trust';
};

const resolveWorktreeSetupCommandsForDismissal = async (
  project: ProjectRef,
  runsIn: SharedTrustRunsIn,
  dismissChoice: SharedTrustDismissChoice,
  isCurrent: () => boolean,
): Promise<string[] | null> => {
  if (!isCurrent()) return null;
  const setup = await getProjectSetup(project);
  if (!isCurrent()) return null;
  if (setup.shared.setupWorktree.length === 0 || setup.personal.setupWorktreeMode === 'replace') {
    return setup.setupWorktree;
  }
  const choice = await answerSharedTrust(project, setup, runsIn, dismissChoice, { isCurrent });
  if (choice === 'cancel' || !isCurrent()) {
    return null;
  }
  return choice === 'trust' ? setup.setupWorktree : setup.personal.setupWorktree;
};

export const resolveWorktreeSetupCommands = async (project: ProjectRef, runsIn: SharedTrustRunsIn, isCurrent: () => boolean): Promise<string[]> => {
  return (await resolveWorktreeSetupCommandsForDismissal(project, runsIn, 'skip', isCurrent)) ?? [];
};

export const resolveWorktreeSetupCommandsOrCancel = async (project: ProjectRef, runsIn: SharedTrustRunsIn, isCurrent: () => boolean): Promise<string[] | null> => {
  return resolveWorktreeSetupCommandsForDismissal(project, runsIn, 'cancel', isCurrent);
};

export const resolveWorktreeTeardownCommands = async (project: ProjectRef, { ask = true }: { ask?: boolean } = {}): Promise<string[]> => {
  const isCurrent = captureRuntimeInstance();
  const assertCurrent = () => {
    if (!isCurrent()) throw new WorktreeKeepStoppedError('switched');
  };
  const setup = await fetchProjectSetup(project);
  assertCurrent();
  if (setup.shared.teardownWorktree.length === 0) {
    return setup.teardownWorktree;
  }
  if (!ask && !setup.trust.trusted) {
    throw new Error('The repository\'s teardown commands are not trusted yet, so the worktree was kept. Archive or delete it yourself to review them.');
  }
  const key = `${project.path}\n${setup.trust.hash}`;
  let pending = pendingTeardownAnswers.get(key);
  if (!pending?.isCurrent()) {
    const answer: Promise<SharedTrustChoice> = answerSharedTrust(project, setup, 'machine', 'skip', { teardown: true, isCurrent })
      .finally(() => { if (pendingTeardownAnswers.get(key)?.answer === answer) pendingTeardownAnswers.delete(key); });
    pending = { isCurrent, answer };
    pendingTeardownAnswers.set(key, pending);
  }
  const choice = await pending.answer;
  assertCurrent();
  return choice === 'trust'
    ? setup.teardownWorktree
    : setup.personal.teardownWorktree;
};

export const resetSharedSetupTrust = (project: ProjectRef): Promise<boolean> => (
  updateProjectSetup(project, { sharedTrustHash: null })
);
