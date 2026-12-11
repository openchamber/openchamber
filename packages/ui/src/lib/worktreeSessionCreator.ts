
import { toast } from '@/components/ui';
import { useSessionUIStore, type NewSessionDraftState } from '@/sync/session-ui-store';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useConfigStore } from '@/stores/useConfigStore';
import { useDirectoryStore } from '@/stores/useDirectoryStore';
import { checkIsGitRepository, resolveGitPrimaryRoot, resolveGitRepositoryPrefix } from '@/lib/gitApi';
import { generateBranchName } from '@/lib/git/branchNameGenerator';
import { getRootBranch } from '@/lib/worktrees/worktreeStatus';
import { getWorktreeSetupWaitEnabled } from '@/lib/openchamberConfig';
import {
  resolveWorktreeSetupCommands,
  resolveWorktreeSetupCommandsOrCancel,
} from '@/lib/sharedTrustConfirmation';
import {
  removeProjectWorktree,
  type ProjectRef,
} from '@/lib/worktrees/worktreeManager';
import { createWorktreeWithDefaults } from '@/lib/worktrees/worktreeCreate';
import {
  createPendingDraftWorktreeRequest,
  rejectPendingDraftWorktreeRequest,
  resolvePendingDraftWorktreeRequest,
  waitForPendingDraftWorktreeRequest,
} from '@/lib/worktrees/pendingDraftWorktree';
import { waitForWorktreeBootstrap } from '@/lib/worktrees/worktreeBootstrap';
import { resolveCreatedWorktreeStartDirectory } from '@/lib/worktrees/worktreeStartDirectory';
import { projectPathForCheckoutFolder } from '@/lib/worktrees/worktreePaths';
import { normalizePath } from '@/lib/pathNormalization';
import { resolveProjectForDirectory } from '@/lib/projectResolution';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { createProjectIdFromPath } from '@/lib/projectId';
import { captureRuntimeInstance } from '@/lib/runtime-switch';
import { formatMessage, useI18nStore } from '@/lib/i18n';

const waitForWorktreeBootstrapIfEnabled = async (project: ProjectRef, directory: string, isCurrentVisit: () => boolean): Promise<void> => {
  if (isCurrentVisit() && await getWorktreeSetupWaitEnabled(project) && isCurrentVisit()) {
    await waitForWorktreeBootstrap(directory);
  }
};

export const resolveProjectRef = (directory: string): ProjectRef | null => {
  const projects = useProjectsStore.getState().projects;
  const normalizedDirectory = normalizePath(directory);
  if (!normalizedDirectory) return null;

  let project: (typeof projects)[number] | null = null;
  let matchedWorktreePathLength = -1;
  for (const [projectPath, worktrees] of useSessionUIStore.getState().availableWorktreesByProject) {
    for (const worktree of worktrees) {
      const worktreePath = normalizePath(worktree.path);
      if (!worktreePath) continue;
      if (normalizedDirectory !== worktreePath && !normalizedDirectory.startsWith(`${worktreePath}/`)) continue;
      if (worktreePath.length <= matchedWorktreePathLength) continue;

      const ownerPaths = [worktree.projectDirectory, projectPath];
      for (const ownerPath of ownerPaths) {
        const owner = projects.find((candidate) => normalizePath(candidate.path) === normalizePath(ownerPath))
          ?? resolveProjectForDirectory(projects, ownerPath);
        if (!owner) continue;
        project = owner;
        matchedWorktreePathLength = worktreePath.length;
        break;
      }
    }
  }

  project ??= resolveProjectForDirectory(projects, normalizedDirectory);
  return project ? { id: project.id, path: project.path } : null;
};

export const resolveFolderProjectRef = async (directory: string): Promise<ProjectRef | null> => {
  const owner = resolveProjectRef(directory);
  const located = await Promise.all([resolveGitRepositoryPrefix(directory), resolveGitPrimaryRoot(directory)])
    .then(([folder, primaryRoot]) => ({ folder, primaryRoot }), () => null);
  if (!located) return owner;
  const projects = useProjectsStore.getState().projects;
  const projectPath = projectPathForCheckoutFolder({ directory, ...located, projectPaths: projects.map((entry) => entry.path) });
  const project = projectPath ? projects.find((entry) => normalizePath(entry.path) === projectPath) : undefined;
  return project ? { id: project.id, path: project.path } : owner;
};

export const createQuickWorktree = async (
  project: ProjectRef,
  { isCurrentVisit, ...options }: { preferredName?: string; startRef?: string; cancelOnTrustDismiss?: boolean; isCurrentVisit: () => boolean },
) => {
  const preferredName = options.preferredName ?? generateBranchName();
  if (!isCurrentVisit()) return null;
  const setupCommands = options.cancelOnTrustDismiss
    ? await resolveWorktreeSetupCommandsOrCancel(project, 'machine', isCurrentVisit)
    : await resolveWorktreeSetupCommands(project, 'machine', isCurrentVisit);
  if (setupCommands === null || !isCurrentVisit()) {
    return null;
  }
  return createWorktreeWithDefaults(project, {
    preferredName,
    mode: 'new',
    branchName: preferredName,
    worktreeName: preferredName,
    startRef: options.startRef,
    setupCommands,
    returnAfterDirectoryCreated: true,
  });
};

let isCreatingWorktreeSession = false;

const isGitRepository = async (directory: string, isCurrentVisit: () => boolean): Promise<boolean> => {
  if (await checkIsGitRepository(directory).catch(() => false)) return true;
  if (isCurrentVisit()) toast.error('Not a Git repository', {
    description: 'Worktrees can only be created in Git repositories.',
  });
  return false;
};



const initializeSessionForWorktree = (sessionId: string, startDirectory: string, metadata: {
  path: string;
  projectDirectory: string;
  branch: string;
  label: string;
  name?: string;
  createdFromBranch?: string;
  kind?: 'pr' | 'standard';
}) => {
  const sessionStore = useSessionUIStore.getState();
  sessionStore.initializeNewOpenChamberSession(sessionId, useConfigStore.getState().agents);
  sessionStore.setSessionDirectory(sessionId, startDirectory);
  sessionStore.setWorktreeMetadata(sessionId, metadata, startDirectory);
  useDirectoryStore.getState().setDirectory(startDirectory, { showOverlay: false });
};


const rollBackCancelledDraftWorktree = (
  requestId: string,
  previousDraft: NewSessionDraftState,
  isCurrentVisit: () => boolean,
): void => {
  void waitForPendingDraftWorktreeRequest(requestId).catch(() => undefined);
  if (!isCurrentVisit()) {
    rejectPendingDraftWorktreeRequest(requestId, new Error('Message was not sent because the runtime changed.'), {
      refusal: new Error(formatMessage(useI18nStore.getState().dictionary, 'session.newWorktree.error.cancelledBySwitch')),
    });
    return;
  }
  const sessionStore = useSessionUIStore.getState();
  rejectPendingDraftWorktreeRequest(requestId, new Error('Worktree creation cancelled'));
  if (!previousDraft.open) {
    sessionStore.resolvePendingDraftWorktreeTarget(requestId, null);
    sessionStore.closeNewSessionDraft();
    return;
  }
  sessionStore.overrideNewSessionDraftTarget({
    selectedProjectId: previousDraft.selectedProjectId,
    directoryOverride: previousDraft.directoryOverride,
    pendingWorktreeRequestId: previousDraft.pendingWorktreeRequestId ?? null,
    bootstrapPendingDirectory: previousDraft.bootstrapPendingDirectory ?? null,
    preserveDirectoryOverride: previousDraft.preserveDirectoryOverride === true,
    title: previousDraft.title,
    initialPrompt: previousDraft.initialPrompt,
  });
};

const createInstantWorktreeDraft = async (options?: {
  initialPrompt?: string;
  title?: string;
  project?: ProjectRef;
}): Promise<string | null> => {
  const currentDraft = useSessionUIStore.getState().newSessionDraft;
  const isCurrentVisit = captureRuntimeInstance();
  if (currentDraft.open && currentDraft.target === 'chat') {
    return null;
  }

  if (isCreatingWorktreeSession) {
    return null;
  }

  const activeProject = options?.project ?? useProjectsStore.getState().getActiveProject();
  if (!activeProject?.path) {
    toast.error('No active project', {
      description: 'Please select a project first.',
    });
    return null;
  }

  const onMachine = nodeIdOfLocation(activeProject.path) !== null;
  if ((!onMachine && !await isGitRepository(activeProject.path, isCurrentVisit)) || !isCurrentVisit()) return null;

  isCreatingWorktreeSession = true;
  const previousDraft = useSessionUIStore.getState().newSessionDraft;
  const pendingRequestId = createPendingDraftWorktreeRequest();

  try {
    const projectRef: ProjectRef = { id: activeProject.id, path: activeProject.path };
    const startDirectory = options?.project ? projectRef.path : previousDraft.directoryOverride ?? projectRef.path;

    const sessionStore = useSessionUIStore.getState();
    if (previousDraft.open) {
      sessionStore.overrideNewSessionDraftTarget({
        projectId: projectRef.id,
        directoryOverride: startDirectory,
        pendingWorktreeRequestId: pendingRequestId,
        preserveDirectoryOverride: true,
        title: options?.title,
        initialPrompt: options?.initialPrompt,
      });
    } else {
      sessionStore.openNewSessionDraft({
        selectedProjectId: projectRef.id,
        directoryOverride: projectRef.path,
        pendingWorktreeRequestId: pendingRequestId,
        preserveDirectoryOverride: true,
        title: options?.title,
        initialPrompt: options?.initialPrompt,
      });
    }

    if (onMachine && !await isGitRepository(projectRef.path, isCurrentVisit)) {
      rollBackCancelledDraftWorktree(pendingRequestId, previousDraft, isCurrentVisit);
      return null;
    }

    const preferredName = generateBranchName();

    const metadata = await createQuickWorktree(projectRef, { preferredName, cancelOnTrustDismiss: true, isCurrentVisit });
    if (!metadata || !isCurrentVisit()) {
      rollBackCancelledDraftWorktree(pendingRequestId, previousDraft, isCurrentVisit);
      return null;
    }

    resolvePendingDraftWorktreeRequest(pendingRequestId, metadata.path);
    useSessionUIStore.getState().overrideNewSessionDraftTarget({
      projectId: projectRef.id,
      directoryOverride: metadata.path,
      pendingWorktreeRequestId: null,
      bootstrapPendingDirectory: metadata.path,
      preserveDirectoryOverride: true,
      title: options?.title,
      initialPrompt: options?.initialPrompt,
    });
    useDirectoryStore.getState().setDirectory(metadata.path, { showOverlay: false });

    return metadata.path;
  } catch (error) {
    if (!isCurrentVisit()) {
      rollBackCancelledDraftWorktree(pendingRequestId, previousDraft, isCurrentVisit);
      return null;
    }
    const message = error instanceof Error ? error.message : 'Failed to create worktree';
    const requestId = useSessionUIStore.getState().newSessionDraft.pendingWorktreeRequestId;
    if (requestId) {
      rejectPendingDraftWorktreeRequest(requestId, error instanceof Error ? error : new Error(message));
      useSessionUIStore.getState().resolvePendingDraftWorktreeTarget(requestId, null);
    }
    useSessionUIStore.getState().setDraftBootstrapPendingDirectory(null);
    toast.error('Failed to create worktree', {
      description: message,
    });
    return null;
  } finally {
    isCreatingWorktreeSession = false;
  }
};

export async function createWorktreeSession(project: ProjectRef | null): Promise<string | null> {
  return createInstantWorktreeDraft(project ? { project } : undefined);
}

export async function createWorktreeDraft(options?: { initialPrompt?: string; title?: string; project?: ProjectRef }): Promise<string | null> {
  return createInstantWorktreeDraft(options);
}

export async function createWorktreeSessionForNewBranch(
  projectDirectory: string,
  preferredBranchName: string,
  startPoint?: string,
  options?: {
    kind?: 'pr' | 'standard';
    worktreeName?: string;
    setUpstream?: boolean;
    upstreamRemote?: string;
    upstreamBranch?: string;
    ensureRemoteName?: string;
    ensureRemoteUrl?: string;
    createdFromBranch?: string;
    returnAfterDirectoryCreated?: boolean;
  }
): Promise<{ id: string; branch: string; path: string; directory: string } | null> {
  if (isCreatingWorktreeSession) {
    return null;
  }

  isCreatingWorktreeSession = true;
  const isCurrentVisit = captureRuntimeInstance();

  try {
    const start = startPoint?.trim() || 'HEAD';
    const base = preferredBranchName?.trim();
    if (!base) {
      throw new Error('Branch name is required');
    }

    const kind = options?.kind ?? 'standard';

    const projectRef = nodeIdOfLocation(projectDirectory)
      ? { id: createProjectIdFromPath(projectDirectory), path: projectDirectory }
      : resolveProjectRef(projectDirectory);
    if (!projectRef) {
      throw new Error('Project is not registered in OpenChamber');
    }

    if (!await isGitRepository(projectRef.path, isCurrentVisit)) return null;
    const setupCommands = await resolveWorktreeSetupCommands(projectRef, 'machine', isCurrentVisit);
    if (!isCurrentVisit()) return null;
    try {
      const rootBranch = await getRootBranch(projectRef.path);
      if (!isCurrentVisit()) return null;
      const metadata = await createWorktreeWithDefaults(projectRef, {
        preferredName: base,
        mode: 'new',
        branchName: base,
        worktreeName: options?.worktreeName || base,
        startRef: start,
        setUpstream: options?.setUpstream,
        upstreamRemote: options?.upstreamRemote,
        upstreamBranch: options?.upstreamBranch,
        ensureRemoteName: options?.ensureRemoteName,
        ensureRemoteUrl: options?.ensureRemoteUrl,
        setupCommands,
        returnAfterDirectoryCreated: options?.returnAfterDirectoryCreated,
      });
      const createdMetadata = {
        ...metadata,
        createdFromBranch: options?.createdFromBranch || rootBranch || start,
        kind,
      };

      await waitForWorktreeBootstrapIfEnabled(projectRef, metadata.path, isCurrentVisit);

      const sessionStore = useSessionUIStore.getState();
      const startDirectory = await resolveCreatedWorktreeStartDirectory(projectRef, metadata, isCurrentVisit);
      if (!isCurrentVisit()) return null;
      const session = await sessionStore.createSession(undefined, startDirectory);
      if (!isCurrentVisit()) return null;
      if (!session) {
        await removeProjectWorktree(projectRef, metadata, { deleteLocalBranch: true }).catch(() => undefined);
        throw new Error('Could not create a session for the worktree.');
      }

      initializeSessionForWorktree(session.id, startDirectory, createdMetadata);

      return { id: session.id, branch: metadata.branch || base, path: metadata.path, directory: startDirectory };
    } catch (error) {
      if (!isCurrentVisit()) return null;
      const message = error instanceof Error ? error.message : 'Failed to create worktree session';
      toast.error('Failed to create worktree', { description: message });
      return null;
    }
  } finally {
    isCreatingWorktreeSession = false;
  }
}
