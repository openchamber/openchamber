
import React from 'react';

import { useRuntimeAPIs } from '@/hooks/useRuntimeAPIs';
import { useMachineBranch } from '@/hooks/useMachineBranch';
import { useWorktreeBootstrapPending } from '@/hooks/useWorktreeBootstrapPending';
import { formatDirectoryName } from '@/lib/utils';
import { useGitBranches, useGitStore, useIsGitRepo } from '@/stores/useGitStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { buildSessionTargetOptions } from '@/sync/session-worktree-contract';
import {
    listProjectWorktrees,
    partitionWorktreesByRegisteredProject,
    preserveClientTrackedWorktreeStatus,
    replaceRepositoryWorktrees,
    worktreeMapsEqual,
} from '@/lib/worktrees/worktreeManager';
import { findIntegrateCheckout } from '@/lib/worktrees/integrateCheckouts';
import { isRefusedDraftWorktreeRequest, subscribePendingDraftWorktreeRequests } from '@/lib/worktrees/pendingDraftWorktree';
import { normalizePath } from '../attachments/filePaths';
import { CHAT_DRAFT_PROJECT_ID } from '@/lib/chatDirectories';
import { useI18n } from '@/lib/i18n';
import { getGitStatus } from '@/lib/gitApi';
import { machinePathOf, nodeIdOfLocation, spaceIdOfLocation } from '@/lib/locations/location';
import { traitsOf } from '@/lib/locations/traits';
import { draftSpaceTarget, isSpaceCreationRequest, isStoppedSpaceCreationRequest, spaceOfCreationRequest } from '@/lib/spaces/space-creation-requests';
import { spacesOfProject, useSpacesStore } from '@/lib/spaces/spaces-store';
import { noteMachineWorktrees, useNodesStore, type NodeMark } from '@/lib/locations/nodes-store';
import { draftMachineOptions, keptMachineProject, listedDraftProjectId, LOCAL_MACHINE_ID, machineDraftProjects, machineTargetOptions, projectsForMachine, sendFirstMachineOf, unavailableMachineOf } from './machineTargetOptions';
import { useMachineWorktreeOptions } from './useMachineWorktreeOptions';
import { openMachineWorkDialog } from '@/components/machine-work/machineWorkDialogState';
import { isVSCodeRuntime } from '@/lib/desktop';

const NO_MACHINES: ReadonlyMap<string, NodeMark> = new Map();
import { useUIStore } from '@/stores/useUIStore';

const BRANCHES_SWR_TTL_MS = 30_000;
const DRAFT_TARGET_REFRESH_THROTTLE_MS = 2_000;

export interface DraftTargetProject {
    id: string;
    path: string;
    label?: string;
    icon?: string | null;
    color?: string | null;
    iconImage?: { mime: string; updatedAt: number; source: 'custom' | 'auto' } | null;
    iconBackground?: string | null;
    kind?: 'chat' | 'project';
}

function releaseDraftDirectoryPin() {
    const store = useSessionUIStore.getState();
    if (store.newSessionDraft?.preserveDirectoryOverride) {
        store.setDraftPreserveDirectoryOverride(false);
    }
}

export function getProjectDisplayLabel(project: { label?: string; path: string }): string {
    return project.label?.trim() || formatDirectoryName(project.path);
}

export function useDraftTarget(enabled: boolean) {
    const configuredProjects: readonly DraftTargetProject[] = useProjectsStore((state) => state.projects);
    const { t } = useI18n();
    const spacesJourney = useSpacesStore((state) => state.journey);
    const chatProject = React.useMemo<DraftTargetProject>(() => ({
        id: CHAT_DRAFT_PROJECT_ID,
        path: '',
        label: t('layout.mainTab.chat'),
        kind: 'chat',
    }), [t]);
    const projects = React.useMemo(() => [chatProject, ...configuredProjects], [chatProject, configuredProjects]);
    const machineNodes = useNodesStore((state) => (isVSCodeRuntime() ? NO_MACHINES : state.nodes));
    const machinesLoaded = useNodesStore((state) => !isVSCodeRuntime() && state.loaded);
    const machineProjects = React.useMemo(() => machineDraftProjects(machineNodes, configuredProjects), [configuredProjects, machineNodes]);
    const activeProjectId = useProjectsStore((state) => state.activeProjectId);
    const setActiveProjectIdOnly = useProjectsStore((state) => state.setActiveProjectIdOnly);
    const newSessionDraft = useSessionUIStore((s) => s.newSessionDraft);
    const setNewSessionDraftTarget = useSessionUIStore((s) => s.setNewSessionDraftTarget);
    const availableWorktreesByProject = useSessionUIStore((s) => s.availableWorktreesByProject);
    const fetchGitStatus = useGitStore((state) => state.fetchStatus);
    const { git: runtimeGit } = useRuntimeAPIs();

    const selectedDraftProject = React.useMemo(() => {
        if (newSessionDraft?.target === 'chat') return chatProject;
        const explicit = newSessionDraft?.selectedProjectId
            ? projects.find((project) => project.id === newSessionDraft.selectedProjectId) ?? machineProjects.get(newSessionDraft.selectedProjectId) ?? keptMachineProject(newSessionDraft.selectedProjectId, newSessionDraft.directoryOverride ?? null)
            : null;
        if (explicit) {
            return explicit;
        }

        const active = activeProjectId
            ? projects.find((project) => project.id === activeProjectId) ?? null
            : null;
        if (active) {
            return active;
        }

        return configuredProjects[0] ?? chatProject;
    }, [activeProjectId, chatProject, configuredProjects, machineProjects, newSessionDraft?.directoryOverride, newSessionDraft?.selectedProjectId, newSessionDraft?.target, projects]);

    const selectedDraftProjectPath = React.useMemo(
        () => selectedDraftProject?.kind === 'chat' ? null : normalizePath(selectedDraftProject?.path ?? null),
        [selectedDraftProject?.kind, selectedDraftProject?.path],
    );
    const draftProjectLabel = selectedDraftProject && selectedDraftProject.kind !== 'chat'
        ? getProjectDisplayLabel(selectedDraftProject)
        : null;

    const selectedDraftProjectBranches = useGitBranches(selectedDraftProjectPath);
    const selectedDraftProjectBranchesFetchedAt = useGitStore(
        (s) => (selectedDraftProjectPath ? s.directories.get(selectedDraftProjectPath)?.lastBranchesFetch ?? 0 : 0),
    );
    const selectedDraftProjectIsGitRepo = useIsGitRepo(selectedDraftProjectPath);
    const hasDraftBranchList = Boolean(selectedDraftProjectBranches?.all);
    const fetchBranches = useGitStore((state) => state.fetchBranches);
    const [isDiscoveringDraftBranches, setIsDiscoveringDraftBranches] = React.useState(false);
    const [dirtyDraftDirectory, setDirtyDraftDirectory] = React.useState<string | null>(null);
    const lastDraftTargetRefreshRef = React.useRef(0);
    const [machineWorktreesRead, setMachineWorktreesRead] = React.useState(0);

    const refreshDraftWorktrees = React.useCallback(async (project: DraftTargetProject) => {
        if (project.kind === 'chat') {
            return;
        }

        try {
            const worktrees = await listProjectWorktrees({ id: project.id, path: project.path }, { force: true });
            const draft = useSessionUIStore.getState().newSessionDraft;
            if (draft.pendingWorktreeRequestId || draft.bootstrapPendingDirectory) {
                return;
            }
            const published = useSessionUIStore.getState().availableWorktreesByProject;
            const replaced = replaceRepositoryWorktrees(published, project.path, worktrees);
            const partitioned = partitionWorktreesByRegisteredProject(useProjectsStore.getState().projects, replaced);
            const next = preserveClientTrackedWorktreeStatus(partitioned, published);
            if (worktreeMapsEqual(next, published)) {
                return;
            }
            useSessionUIStore.setState({
                availableWorktrees: [...next.values()].flat(),
                availableWorktreesByProject: next,
            });
        } catch {
            // Keep the last known list; the next focus or picker open retries.
        }
    }, []);

    const refreshDraftTarget = React.useCallback(() => {
        if (
            !enabled
            || !selectedDraftProject
            || selectedDraftProject.kind === 'chat'
            || !selectedDraftProjectPath
            || !runtimeGit
            || selectedDraftProjectIsGitRepo !== true
            || newSessionDraft?.pendingWorktreeRequestId
            || newSessionDraft?.bootstrapPendingDirectory
            || useGitStore.getState().isAskingRemotes(selectedDraftProjectPath)
        ) {
            return;
        }

        const now = Date.now();
        if (now - lastDraftTargetRefreshRef.current < DRAFT_TARGET_REFRESH_THROTTLE_MS) {
            return;
        }
        lastDraftTargetRefreshRef.current = now;

        void fetchBranches(selectedDraftProjectPath, runtimeGit);
        void refreshDraftWorktrees(selectedDraftProject);
        setMachineWorktreesRead((read) => read + 1);
    }, [
        enabled,
        fetchBranches,
        newSessionDraft?.bootstrapPendingDirectory,
        newSessionDraft?.pendingWorktreeRequestId,
        refreshDraftWorktrees,
        runtimeGit,
        selectedDraftProject,
        selectedDraftProjectIsGitRepo,
        selectedDraftProjectPath,
    ]);

    React.useEffect(() => {
        lastDraftTargetRefreshRef.current = 0;
    }, [selectedDraftProjectPath]);

    React.useEffect(() => {
        if (!enabled) {
            return;
        }

        const refreshWhenVisible = () => {
            if (document.visibilityState === 'hidden') {
                return;
            }
            refreshDraftTarget();
        };
        window.addEventListener('focus', refreshWhenVisible);
        document.addEventListener('visibilitychange', refreshWhenVisible);
        return () => {
            window.removeEventListener('focus', refreshWhenVisible);
            document.removeEventListener('visibilitychange', refreshWhenVisible);
        };
    }, [enabled, refreshDraftTarget]);

    React.useEffect(() => {
        if (!enabled || !selectedDraftProjectPath || !runtimeGit || selectedDraftProjectIsGitRepo !== null) {
            return;
        }

        void fetchGitStatus(selectedDraftProjectPath, runtimeGit, { silent: true });
    }, [fetchGitStatus, runtimeGit, selectedDraftProjectIsGitRepo, selectedDraftProjectPath, enabled]);

    React.useEffect(() => {
        if (!enabled || !selectedDraftProjectPath || !selectedDraftProject || !runtimeGit || selectedDraftProjectIsGitRepo !== true) {
            setIsDiscoveringDraftBranches(false);
            return;
        }

        const isStale =
            !selectedDraftProjectBranchesFetchedAt ||
            Date.now() - selectedDraftProjectBranchesFetchedAt > BRANCHES_SWR_TTL_MS;

        if (hasDraftBranchList && !isStale) {
            setIsDiscoveringDraftBranches(false);
            return;
        }

        let cancelled = false;
        setIsDiscoveringDraftBranches(!hasDraftBranchList);

        void fetchBranches(selectedDraftProjectPath, runtimeGit)
            .finally(() => {
                if (!cancelled) {
                    setIsDiscoveringDraftBranches(false);
                }
            });

        return () => {
            cancelled = true;
        };
    }, [fetchBranches, runtimeGit, selectedDraftProject, selectedDraftProjectBranchesFetchedAt, hasDraftBranchList, selectedDraftProjectIsGitRepo, selectedDraftProjectPath, enabled]);

    const selectedDraftProjectCurrentBranch = selectedDraftProjectBranches?.current?.trim() ?? '';

    const projectRootBranchOption = React.useMemo(() => {
        if (!selectedDraftProject) {
            return null;
        }
        const value = normalizePath(selectedDraftProject.path);
        if (!value) {
            return null;
        }
        if (!selectedDraftProjectCurrentBranch) {
            return null;
        }
        return {
            value,
            label: selectedDraftProjectCurrentBranch,
        };
    }, [selectedDraftProject, selectedDraftProjectCurrentBranch]);

    const worktreeBranchOptions = React.useMemo(() => {
        if (!selectedDraftProject) {
            return [];
        }

        const worktrees = (() => {
            if (!selectedDraftProjectPath) {
                return [];
            }
            return availableWorktreesByProject.get(selectedDraftProjectPath)
                ?? availableWorktreesByProject.get(selectedDraftProject.path)
                ?? [];
        })();

        return buildSessionTargetOptions({
            projectRoot: normalizePath(selectedDraftProject.path) ?? '',
            rootBranch: selectedDraftProjectCurrentBranch,
            worktrees,
            pendingBootstrapDirectory: newSessionDraft?.bootstrapPendingDirectory ?? null,
        }).filter((option) => option.kind === 'worktree');
    }, [availableWorktreesByProject, newSessionDraft?.bootstrapPendingDirectory, selectedDraftProject, selectedDraftProjectCurrentBranch, selectedDraftProjectPath]);

    const isolatedSpacesEnabled = useUIStore((state) => state.isolatedSpacesEnabled);
    const spaceBranchOptions = React.useMemo(() => {
        if (!isolatedSpacesEnabled || !spacesJourney || !selectedDraftProjectPath) return [];
        return spacesOfProject(spacesJourney, selectedDraftProjectPath).flatMap((entry) => {
            const value = normalizePath(entry.directory);
            if (!value || (entry.state !== 'running' && entry.state !== 'exited')) return [];
            return [{ value, label: entry.name || t('sessions.sidebar.grouping.spaceUnnamed') }];
        });
    }, [isolatedSpacesEnabled, selectedDraftProjectPath, spacesJourney, t]);


    const draftSpace = draftSpaceTarget(newSessionDraft?.pendingWorktreeRequestId, spacesJourney);
    const draftSpaceDirectory = draftSpace?.kind === 'ready' ? normalizePath(draftSpace.directory) : null;
    const selectedDraftDirectory = React.useMemo(
        () => draftSpaceDirectory
            ?? normalizePath(newSessionDraft?.bootstrapPendingDirectory ?? null)
            ?? normalizePath(newSessionDraft?.directoryOverride ?? null)
            ?? selectedDraftProjectPath,
        [draftSpaceDirectory, newSessionDraft?.bootstrapPendingDirectory, newSessionDraft?.directoryOverride, selectedDraftProjectPath],
    );

    const selectedMachineId = nodeIdOfLocation(selectedDraftDirectory);

    const machineOptions = React.useMemo(
        () => draftMachineOptions(machineNodes, selectedMachineId, t('chat.chatInput.machines.thisComputer'), t('sessions.sidebar.grouping.machineUnnamed')),
        [machineNodes, selectedMachineId, t],
    );

    const visibleProjects = React.useMemo(
        () => projectsForMachine(machineNodes, selectedMachineId, configuredProjects, chatProject),
        [chatProject, configuredProjects, machineNodes, selectedMachineId],
    );

    const machineRootOptions = React.useMemo(() => {
        const base = machineTargetOptions(machineNodes, selectedDraftProjectPath, selectedDraftDirectory, t('sessions.sidebar.grouping.machineUnnamed'));
        if (selectedMachineId && selectedDraftProjectPath && nodeIdOfLocation(selectedDraftProjectPath) === selectedMachineId && !base.some((option) => option.value === selectedDraftProjectPath)) {
            const node = machineNodes.get(selectedMachineId);
            const label = node?.name || t('sessions.sidebar.grouping.machineUnnamed');
            return [...base, { value: selectedDraftProjectPath, label, ...(node?.reach !== 'online' ? { unavailable: true as const } : {}) }];
        }
        return base;
    }, [machineNodes, selectedDraftDirectory, selectedDraftProjectPath, selectedMachineId, t]);

    const selectedMachineRoot = selectedMachineId === null
        ? null
        : (machineRootOptions.find((option) => option.value === selectedDraftDirectory)
            ?? machineRootOptions.find((option) => nodeIdOfLocation(option.value) === selectedMachineId))?.value ?? null;
    const selectedMachineRootBranch = useMachineBranch(enabled ? selectedMachineRoot : null);
    const machineBranchOptions = React.useMemo(
        () => machineRootOptions.map((option) => (option.value === selectedMachineRoot
            ? { ...option, label: selectedMachineRootBranch ?? formatDirectoryName(machinePathOf(option.value)) }
            : option)),
        [machineRootOptions, selectedMachineRoot, selectedMachineRootBranch],
    );

    const machineWorktreeOptions = useMachineWorktreeOptions(
        enabled && selectedDraftProject?.kind !== 'chat',
        selectedDraftProject?.id ?? null,
        machineBranchOptions,
        `${machineWorktreesRead}\n${selectedDraftDirectory ?? ''}`,
    );

    const unavailableDraftMachine = unavailableMachineOf(machineNodes, machinesLoaded, selectedDraftDirectory, t('sessions.sidebar.grouping.machineUnnamed'));

    const selectedDraftDirectoryBootstrapPending = useWorktreeBootstrapPending(selectedDraftDirectory);
    const draftDirectoryNeedsFreshStatusRef = React.useRef<string | null>(null);

    React.useEffect(() => {
        if (
            !enabled
            || !selectedDraftDirectory
            || selectedDraftProject?.kind === 'chat'
            || spaceIdOfLocation(selectedDraftDirectory) !== null
            || newSessionDraft?.pendingWorktreeRequestId
            || newSessionDraft?.bootstrapPendingDirectory
            || selectedDraftDirectoryBootstrapPending
        ) {
            if (selectedDraftDirectoryBootstrapPending && selectedDraftDirectory) {
                draftDirectoryNeedsFreshStatusRef.current = selectedDraftDirectory;
            }
            setDirtyDraftDirectory(null);
            return;
        }

        let cancelled = false;
        setDirtyDraftDirectory(null);
        const needsFreshStatus = draftDirectoryNeedsFreshStatusRef.current === selectedDraftDirectory;
        const statusRequest = needsFreshStatus
            ? getGitStatus(selectedDraftDirectory, { mode: 'light', fresh: true })
            : getGitStatus(selectedDraftDirectory, { mode: 'light' });
        statusRequest
            .then((status) => {
                if (!cancelled && needsFreshStatus && draftDirectoryNeedsFreshStatusRef.current === selectedDraftDirectory) {
                    draftDirectoryNeedsFreshStatusRef.current = null;
                }
                if (!cancelled && (status.files?.length ?? 0) > 0) {
                    setDirtyDraftDirectory(selectedDraftDirectory);
                }
            })
            .catch(() => {
                if (!cancelled) setDirtyDraftDirectory(null);
            });

        return () => {
            cancelled = true;
        };
    }, [enabled, newSessionDraft?.bootstrapPendingDirectory, newSessionDraft?.pendingWorktreeRequestId, selectedDraftDirectory, selectedDraftDirectoryBootstrapPending, selectedDraftProject?.kind]);

    const shouldKeepMissingSelectedDraftDirectory = React.useMemo(() => {
        const pendingDirectory = normalizePath(newSessionDraft?.bootstrapPendingDirectory ?? null);
        return Boolean(
            newSessionDraft?.preserveDirectoryOverride
            ||
            newSessionDraft?.pendingWorktreeRequestId
            || selectedDraftDirectoryBootstrapPending
            || (pendingDirectory && pendingDirectory === selectedDraftDirectory)
            || nodeIdOfLocation(selectedDraftDirectory) !== null
        );
    }, [newSessionDraft?.bootstrapPendingDirectory, newSessionDraft?.pendingWorktreeRequestId, newSessionDraft?.preserveDirectoryOverride, selectedDraftDirectory, selectedDraftDirectoryBootstrapPending]);

    const draftBranchItems = React.useMemo(() => {
        const baseItems: Array<{ value: string; label: string }> = [];
        if (projectRootBranchOption) {
            baseItems.push(projectRootBranchOption);
        }
        baseItems.push(...worktreeBranchOptions, ...spaceBranchOptions, ...machineBranchOptions, ...machineWorktreeOptions);

        if (!selectedDraftDirectory) {
            return baseItems;
        }
        if (baseItems.some((option) => option.value === selectedDraftDirectory)) {
            return baseItems;
        }
        if (!shouldKeepMissingSelectedDraftDirectory || findIntegrateCheckout(selectedDraftDirectory)) {
            return baseItems;
        }
        return [
            ...baseItems,
            { value: selectedDraftDirectory, label: unavailableDraftMachine ?? formatDirectoryName(selectedDraftDirectory) },
        ];
    }, [machineBranchOptions, machineWorktreeOptions, projectRootBranchOption, selectedDraftDirectory, shouldKeepMissingSelectedDraftDirectory, spaceBranchOptions, unavailableDraftMachine, worktreeBranchOptions]);

    const worktreeRequestRefused = React.useSyncExternalStore(subscribePendingDraftWorktreeRequests, () => isRefusedDraftWorktreeRequest(newSessionDraft?.pendingWorktreeRequestId));
    const selectedDraftBranchLabel = React.useMemo(() => {
        if (newSessionDraft?.pendingWorktreeRequestId) {
            if (isStoppedSpaceCreationRequest(newSessionDraft.pendingWorktreeRequestId)) return t('spaces.draft.unavailable');
            if (!isSpaceCreationRequest(newSessionDraft.pendingWorktreeRequestId)) {
                return t(worktreeRequestRefused ? 'session.newWorktree.error.createWorktreeFailed' : 'session.newWorktree.actions.creating');
            }
            const space = spaceOfCreationRequest(newSessionDraft.pendingWorktreeRequestId);
            const entry = space ? spacesJourney?.get(space) : undefined;
            return entry && entry.state === 'running' ? entry.name : t('spaces.draft.preparing');
        }
        const selectedValue = selectedDraftDirectory ?? draftBranchItems[0]?.value ?? null;
        if (!selectedValue) {
            return null;
        }
        return draftBranchItems.find((item) => item.value === selectedValue)?.label ?? formatDirectoryName(selectedValue);
    }, [draftBranchItems, newSessionDraft?.pendingWorktreeRequestId, selectedDraftDirectory, spacesJourney, t, worktreeRequestRefused]);


    const selectedDraftBranchIsKnown = React.useMemo(() => {
        if (!selectedDraftDirectory) {
            return true;
        }
        if (projectRootBranchOption?.value === selectedDraftDirectory) {
            return true;
        }
        return [...worktreeBranchOptions, ...spaceBranchOptions, ...machineBranchOptions, ...machineWorktreeOptions].some((option) => option.value === selectedDraftDirectory);
    }, [machineBranchOptions, machineWorktreeOptions, projectRootBranchOption?.value, selectedDraftDirectory, spaceBranchOptions, worktreeBranchOptions]);

    React.useEffect(() => {
        if (!newSessionDraft?.open || !newSessionDraft?.preserveDirectoryOverride) {
            return;
        }
        if (!selectedDraftDirectory || !selectedDraftBranchIsKnown || traitsOf(selectedDraftDirectory).isolated) {
            return;
        }
        useSessionUIStore.getState().setDraftPreserveDirectoryOverride(false);
    }, [newSessionDraft?.open, newSessionDraft?.preserveDirectoryOverride, selectedDraftBranchIsKnown, selectedDraftDirectory]);

    const shouldShowDraftBranchSelector = React.useMemo(() => {
        if (selectedMachineId !== null) {
            return Boolean(selectedDraftProject && selectedDraftProject.kind !== 'chat');
        }
        if (selectedDraftProjectIsGitRepo !== true) {
            return false;
        }
        if (isDiscoveringDraftBranches) {
            return false;
        }
        if (projectRootBranchOption) {
            return true;
        }
        return worktreeBranchOptions.length > 0;
    }, [isDiscoveringDraftBranches, projectRootBranchOption, selectedDraftProject, selectedDraftProjectIsGitRepo, selectedMachineId, worktreeBranchOptions.length]);

    const handleDraftMachineChange = React.useCallback((machineId: string) => {
        const draft = useSessionUIStore.getState().newSessionDraft;
        if (draft?.pendingWorktreeRequestId || draft?.bootstrapPendingDirectory) {
            return;
        }
        const listedProjectId = listedDraftProjectId(selectedDraftProject, visibleProjects);
        if (machineId === LOCAL_MACHINE_ID) {
            if (selectedMachineId === null) return;
            releaseDraftDirectoryPin();
            const localMatch = configuredProjects.find((entry) => entry.id === listedProjectId);
            const activeMatch = activeProjectId
                ? configuredProjects.find((entry) => entry.id === activeProjectId)
                : undefined;
            const target = localMatch ?? activeMatch ?? configuredProjects[0] ?? chatProject;
            if (target.kind === 'chat') {
                setNewSessionDraftTarget({ projectId: CHAT_DRAFT_PROJECT_ID, directoryOverride: null }, { force: true });
                return;
            }
            if (activeProjectId !== target.id) setActiveProjectIdOnly(target.id);
            setNewSessionDraftTarget({ projectId: target.id, directoryOverride: target.path }, { force: true });
            return;
        }
        if (selectedMachineId === machineId) return;
        const remoteProjects = projectsForMachine(machineNodes, machineId, configuredProjects, chatProject);
        const target = remoteProjects.find((entry) => entry.id === listedProjectId) ?? remoteProjects[0] ?? null;
        if (target) {
            releaseDraftDirectoryPin();
            setNewSessionDraftTarget({ projectId: target.id, directoryOverride: target.path }, { force: true });
            return;
        }
        if (selectedDraftProject && selectedDraftProject.kind !== 'chat' && draft) {
            openMachineWorkDialog({
                kind: 'use-project',
                directory: selectedDraftProject.path,
                label: draftProjectLabel ?? selectedDraftProject.path,
                machineId,
                next: { kind: 'draft', projectId: selectedDraftProject.id, draftId: draft.draftId },
            });
        }
    }, [activeProjectId, chatProject, configuredProjects, draftProjectLabel, machineNodes, selectedDraftProject, selectedMachineId, setActiveProjectIdOnly, setNewSessionDraftTarget, visibleProjects]);

    const handleDraftProjectChange = React.useCallback((projectId: string) => {
        const draft = useSessionUIStore.getState().newSessionDraft;
        if (draft?.pendingWorktreeRequestId || draft?.bootstrapPendingDirectory) {
            return;
        }
        const project = visibleProjects.find((entry) => entry.id === projectId)
            ?? projects.find((entry) => entry.id === projectId);
        if (!project) {
            return;
        }
        if (draft?.preserveDirectoryOverride && projectId === selectedDraftProject?.id) {
            return;
        }
        releaseDraftDirectoryPin();
        if (project.kind === 'chat') {
            setNewSessionDraftTarget({ projectId: CHAT_DRAFT_PROJECT_ID, directoryOverride: null }, { force: true });
            return;
        }
        if (selectedMachineId === null && activeProjectId !== projectId) {
            setActiveProjectIdOnly(projectId);
        }
        setNewSessionDraftTarget({
            projectId,
            directoryOverride: project.path,
        }, { force: true });
    }, [activeProjectId, projects, selectedDraftProject?.id, selectedMachineId, setActiveProjectIdOnly, setNewSessionDraftTarget, visibleProjects]);

    const handleDraftDirectoryChange = React.useCallback((directory: string) => {
        const draft = useSessionUIStore.getState().newSessionDraft;
        if (draft?.pendingWorktreeRequestId || draft?.bootstrapPendingDirectory) {
            return;
        }
        const sendFirst = sendFirstMachineOf(directory);
        if (sendFirst !== null) {
            if (selectedDraftProject && draft) openMachineWorkDialog({ kind: 'use-project', directory: selectedDraftProject.path, label: draftProjectLabel ?? selectedDraftProject.path, machineId: sendFirst, next: { kind: 'draft', projectId: selectedDraftProject.id, draftId: draft.draftId } });
            return;
        }
        if (!selectedDraftProject) {
            return;
        }
        if (draft?.preserveDirectoryOverride && normalizePath(directory) === selectedDraftDirectory) {
            return;
        }
        releaseDraftDirectoryPin();
        const machineWorktree = machineWorktreeOptions.find((option) => option.value === normalizePath(directory));
        if (machineWorktree) noteMachineWorktrees(machineWorktree.root, [machineWorktree.value], 'chosen');
        setNewSessionDraftTarget({
            projectId: selectedDraftProject.id,
            directoryOverride: directory,
        }, { force: true });
        if (traitsOf(directory).isolated) useSessionUIStore.getState().setDraftPreserveDirectoryOverride(true);
    }, [draftProjectLabel, machineWorktreeOptions, selectedDraftDirectory, selectedDraftProject, setNewSessionDraftTarget]);
    return {
        projects: visibleProjects,
        selectedMachineId,
        machineOptions,
        handleDraftMachineChange,
        selectedDraftProject,
        selectedDraftProjectPath,
        draftProjectLabel,
        selectedDraftDirectory,
        selectedDraftBranchLabel,
        selectedDraftBranchIsKnown,
        selectedDraftDirectoryHasUncommittedChanges: dirtyDraftDirectory === selectedDraftDirectory,
        projectRootBranchOption,
        worktreeBranchOptions,
        spaceBranchOptions,
        machineBranchOptions,
        machineWorktreeOptions,
        unavailableDraftMachine,
        draftBranchItems,
        shouldShowDraftBranchSelector,
        handleDraftProjectChange,
        handleDraftDirectoryChange,
        refreshDraftTarget,
    };
}
