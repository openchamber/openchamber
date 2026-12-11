
import { createSpace, type CreateSpaceRequest, type GrantRequest, type SpaceEntry, type SpaceFailure } from './spaces-api';
import { refreshSpacesJourney, spacesRuntimeGeneration, useSpacesStore } from './spaces-store';
import {
  createPendingDraftWorktreeRequest,
  rejectPendingDraftWorktreeRequest,
  resolvePendingDraftWorktreeRequest,
  waitForPendingDraftWorktreeRequest,
} from '@/lib/worktrees/pendingDraftWorktree';
import { delay } from '@/lib/timing/delay';
import { withDeadline } from '@/lib/timing/withDeadline';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { noteSpaceModelAccess } from './space-model-offer';
import type { SpaceSetupPlan } from './space-setup';
import { forgetSpaceCreationRequest, noteSpaceCreationRequest } from './space-creation-requests';

export type SpaceModelAccess = Extract<GrantRequest, { kind: 'model' | 'login' | 'custom' }>;

type CreationOutcome = { kind: 'ready'; directory: string } | { kind: 'unconfirmed' } | { kind: 'failed'; failure: SpaceFailure };

const LIST_ATTEMPTS = 3;
const LIST_RETRY_MS = 1_000;
const LIST_READ_DEADLINE_MS = 10_000;
const CONFIRMATION_FAILED: CreationOutcome = { kind: 'failed', failure: { code: 'space_directory_unconfirmed', message: '' } };

const outcomeOf = (entry: SpaceEntry | undefined): CreationOutcome | null => {
  if (!entry) return { kind: 'failed', failure: { code: 'space_missing', message: '' } };
  if (entry.state === 'failed' || entry.state === 'missing') return { kind: 'failed', failure: entry.failure ?? { code: 'space_creation_failed', message: '' } };
  if (entry.state === 'preparing') return null;
  return entry.directory === null ? { kind: 'unconfirmed' } : { kind: 'ready', directory: entry.directory };
};

const waitForOutcome = (spaceId: string): Promise<CreationOutcome> => new Promise((resolve) => {
  const settle = (entry: SpaceEntry | undefined): boolean => {
    const outcome = outcomeOf(entry);
    if (outcome) resolve(outcome);
    return outcome !== null;
  };
  if (settle(useSpacesStore.getState().journey?.get(spaceId))) return;
  const unsubscribe = useSpacesStore.subscribe((state) => {
    if (settle(state.journey?.get(spaceId))) unsubscribe();
  });
});

const untilReadOrReset = <T>(wait: Promise<T>, onReset: T): Promise<T> => {
  const generation = spacesRuntimeGeneration();
  let stop = () => {};
  return new Promise<T>((resolve) => {
    stop = useSpacesStore.subscribe(() => { if (spacesRuntimeGeneration() !== generation) resolve(onReset); });
    wait.then(resolve, () => resolve(onReset));
  }).finally(() => stop());
};

const confirmDirectory = async (spaceId: string, isCurrentVisit: () => boolean): Promise<CreationOutcome> => {
  const generation = spacesRuntimeGeneration();
  for (let attempt = 1; attempt <= LIST_ATTEMPTS; attempt += 1) {
    if (spacesRuntimeGeneration() !== generation || !isCurrentVisit()) return CONFIRMATION_FAILED;
    const read = await untilReadOrReset(withDeadline(LIST_READ_DEADLINE_MS, refreshSpacesJourney(isCurrentVisit), 'The space list').then(() => true), false);
    if (spacesRuntimeGeneration() !== generation) return CONFIRMATION_FAILED;
    const outcome = outcomeOf(useSpacesStore.getState().journey?.get(spaceId));
    if (outcome === null) return waitForOutcome(spaceId);
    if (outcome.kind !== 'unconfirmed') return outcome;
    if (read) break;
    if (attempt < LIST_ATTEMPTS) await untilReadOrReset(delay(LIST_RETRY_MS), undefined);
  }
  return CONFIRMATION_FAILED;
};

const waitForSetup = (spaceId: string): Promise<void> => new Promise((resolve) => {
  const settled = (entry: SpaceEntry | undefined): boolean => (
    !entry || entry.state !== 'running' || (entry.setup?.state !== 'running' && entry.setup?.state !== 'queued')
  );
  if (settled(useSpacesStore.getState().journey?.get(spaceId))) {
    resolve();
    return;
  }
  const unsubscribe = useSpacesStore.subscribe((state) => {
    if (!settled(state.journey?.get(spaceId))) return;
    unsubscribe();
    resolve();
  });
});

type StartSpaceCreationOptions = {
  projectId: string;
  request: Omit<CreateSpaceRequest, 'setupCommands' | 'grants'>;
  setup: SpaceSetupPlan;
  access: readonly SpaceModelAccess[];
  refusalMessage: string;
  isCurrentVisit: () => boolean;
};

export const startSpaceCreation = async ({ projectId, request, setup, access, refusalMessage, isCurrentVisit }: StartSpaceCreationOptions): Promise<SpaceEntry | null> => {
  const entry = await createSpace({ ...request, setupCommands: setup.commands, grants: [...access] });
  if (!isCurrentVisit()) return null;
  useSpacesStore.getState().addJourneyEntry(entry);

  const requestId = createPendingDraftWorktreeRequest();
  noteSpaceCreationRequest(requestId, entry.id);
  if (entry.directory) noteSpaceModelAccess({ requestId, directory: entry.directory }, access.map((grant) => grant.provider));
  void waitForPendingDraftWorktreeRequest(requestId).catch(() => undefined);
  const sessionStore = useSessionUIStore.getState();
  const target = { directoryOverride: request.projectDirectory, pendingWorktreeRequestId: requestId, preserveDirectoryOverride: true };
  if (sessionStore.newSessionDraft?.open) sessionStore.overrideNewSessionDraftTarget({ projectId, ...target });
  else sessionStore.openNewSessionDraft({ selectedProjectId: projectId, ...target });

  void finishCreation(entry.id, requestId, access.length > 0, setup.waitBeforeSending && entry.setup?.state === 'queued', refusalMessage, isCurrentVisit);
  return entry;
};

const finishCreation = async (spaceId: string, requestId: string, carriedAccess: boolean, waitForSetupCommands: boolean, refusalMessage: string, isCurrentVisit: () => boolean): Promise<void> => {
  let outcome = await waitForOutcome(spaceId);
  while (outcome.kind === 'unconfirmed' && isCurrentVisit()) outcome = await confirmDirectory(spaceId, isCurrentVisit);
  if (outcome.kind === 'ready' && carriedAccess && isCurrentVisit()) await untilReadOrReset(refreshSpacesJourney(isCurrentVisit), undefined);
  const failures = useSpacesStore.getState().journey?.get(spaceId)?.accessFailures ?? [];
  const readyDirectory = outcome.kind === 'ready' && failures.length === 0 ? outcome.directory : null;
  if (readyDirectory !== null && waitForSetupCommands) await waitForSetup(spaceId);
  if (!isCurrentVisit()) {
    rejectPendingDraftWorktreeRequest(requestId, new Error('Message was not sent because the runtime changed.'), { refusal: new Error(refusalMessage) });
    return;
  }
  if (readyDirectory !== null) {
    resolvePendingDraftWorktreeRequest(requestId, readyDirectory, { keep: true });
    return;
  }
  forgetSpaceCreationRequest(requestId);
  rejectPendingDraftWorktreeRequest(requestId, new Error(refusalMessage));
  useSessionUIStore.getState().resolvePendingDraftWorktreeTarget(requestId, null);
};
