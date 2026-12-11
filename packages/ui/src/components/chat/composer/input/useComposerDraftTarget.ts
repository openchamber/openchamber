import type { useComposerSessionScope } from './useComposerSessionScope';
import type { useComposerRuntime } from './useComposerRuntime';
import type { useComposerPreferences } from './useComposerPreferences';
import type { useComposerMobilePanels } from './useComposerMobilePanels';
import type { useComposerExpansion } from './useComposerExpansion';
import React from 'react';
import { useUIStore } from '@/stores/useUIStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { cn } from '@/lib/utils';
import { useChatSurfaceMode } from '../../useChatSurfaceMode';
import { useDirectoryStore } from '@/stores/useDirectoryStore';
import { useDraftHeading } from '../../useDraftHeading';
import { useDraftTarget } from '../../composer/state/useDraftTarget';
import { isSpaceCreationRequest } from '@/lib/spaces/space-creation-requests';
import { spaceHostProjectOf } from '../state/machineTargetOptions';
import { isDraftSendWaiting, subscribeDraftSendWaiting } from '@/lib/worktrees/pendingDraftWorktree';
import { createWorktreeDraft } from '@/lib/worktreeSessionCreator';
import { useDraftProjectPickerOwner } from '@/hooks/useDraftProjectPickerOwner';
import type { ChatInputProps } from './chatInputProps';

type Dependencies = {
    sessionScope: Pick<ReturnType<typeof useComposerSessionScope>, 'newSessionDraftOpen' | 'newSessionDraft' | 'setNewSessionDraftTarget'>;
    runtime: Pick<ReturnType<typeof useComposerRuntime>, 'isVSCode'>;
    mobilePanels: Pick<ReturnType<typeof useComposerMobilePanels>, 'mobileDraftPicker' | 'setMobileDraftPicker'>;
    preferences: Pick<ReturnType<typeof useComposerPreferences>, 'isMobile'>;
    expansion: Pick<ReturnType<typeof useComposerExpansion>, 'isDesktopExpanded'>;
    props: Pick<ChatInputProps, 'draftPresentationExiting'>;
};

export function useComposerDraftTarget({
    sessionScope, runtime, mobilePanels, preferences, expansion, props,
}: Dependencies) {
    const { newSessionDraftOpen, newSessionDraft, setNewSessionDraftTarget } = sessionScope;
    const { isVSCode } = runtime;
    const { mobileDraftPicker, setMobileDraftPicker } = mobilePanels;
    const { isMobile } = preferences;
    const { isDesktopExpanded } = expansion;
    const { draftPresentationExiting } = props;

    const showDraftTargetSelectors = newSessionDraftOpen && !isVSCode;

    const {
        projects: draftProjects,
        selectedMachineId,
        machineOptions,
        handleDraftMachineChange,
        selectedDraftProject,
        draftProjectLabel,
        selectedDraftDirectory,
        selectedDraftBranchLabel,
        selectedDraftBranchIsKnown,
        selectedDraftDirectoryHasUncommittedChanges,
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
    } = useDraftTarget(showDraftTargetSelectors);

    const draftHeading = useDraftHeading(draftProjectLabel);

    const handleMobileDraftPickerChange = React.useCallback((picker: 'machine' | 'project' | 'branch' | null) => {
        if (picker === 'branch') {
            refreshDraftTarget();
        }
        setMobileDraftPicker(picker);
    }, [refreshDraftTarget, setMobileDraftPicker]);

    useDraftProjectPickerOwner(isMobile, mobileDraftPicker === 'project', () => {
        if (!showDraftTargetSelectors || !selectedDraftProject) return;
        setMobileDraftPicker('project');
    });

    const isolatedSpacesEnabled = useUIStore((state) => state.isolatedSpacesEnabled);

    const [newSpaceProject, setNewSpaceProject] = React.useState<{ id: string; path: string } | null>(null);

    const draftRequestId = newSessionDraft?.pendingWorktreeRequestId ?? null;

    const messageWaitsForSpace = React.useSyncExternalStore(
        subscribeDraftSendWaiting,
        () => isDraftSendWaiting(draftRequestId) && isSpaceCreationRequest(draftRequestId),
    );

    const handleCreateSpace = React.useMemo(() => {
        const project = isolatedSpacesEnabled && !isVSCode ? spaceHostProjectOf(selectedDraftProject) : null;
        return project ? () => setNewSpaceProject(project) : undefined;
    }, [isVSCode, isolatedSpacesEnabled, selectedDraftProject]);

    const [newWorktreeProject, setNewWorktreeProject] = React.useState<{ id: string; path: string } | null>(null);

    const handleCreateCustomWorktree = React.useMemo(() => {
        if (!selectedDraftProject || selectedDraftProject.kind === 'chat') return undefined;
        const project = { id: selectedDraftProject.id, path: selectedDraftProject.path };
        return () => setNewWorktreeProject(project);
    }, [selectedDraftProject]);

    const handleCreateMachineWorktree = React.useMemo(() => {
        if (!selectedDraftProject || selectedDraftProject.kind === 'chat') return undefined;
        const projectId = selectedDraftProject.id;
        return (root: string, kind: 'quick' | 'custom') => {
            if (kind === 'custom') setNewWorktreeProject({ id: projectId, path: root });
            else void createWorktreeDraft({ project: { id: projectId, path: root } });
        };
    }, [selectedDraftProject]);

    const handleCustomWorktreeCreated = React.useCallback((worktreePath: string) => {
        const project = newWorktreeProject;
        if (!project) return;
        const sessionStore = useSessionUIStore.getState();
        if (sessionStore.newSessionDraft.open) {
            sessionStore.overrideNewSessionDraftTarget({
                projectId: project.id,
                directoryOverride: worktreePath,
                pendingWorktreeRequestId: null,
                bootstrapPendingDirectory: worktreePath,
                preserveDirectoryOverride: true,
            });
        } else {
            sessionStore.openNewSessionDraft({
                selectedProjectId: project.id,
                directoryOverride: worktreePath,
                bootstrapPendingDirectory: worktreePath,
                preserveDirectoryOverride: true,
            });
        }
        useDirectoryStore.getState().setDirectory(worktreePath, { showOverlay: false });
    }, [newWorktreeProject]);

    const chatSurfaceMode = useChatSurfaceMode();

    const isMiniChatSurface = chatSurfaceMode === 'mini-chat';


    const showDesktopDraftPresentation = (newSessionDraftOpen || draftPresentationExiting)
        && !isDesktopExpanded
        && !isMobile
        && !isVSCode
        && !isMiniChatSurface;

    const draftPresentationClassName = cn(
        'transition-opacity duration-[120ms] ease-out motion-reduce:transition-none',
        draftPresentationExiting && 'pointer-events-none opacity-0',
    );

    React.useEffect(() => {
        if (!showDraftTargetSelectors || !selectedDraftProject || selectedDraftProject.kind === 'chat' || !selectedDraftDirectory) {
            return;
        }
        if (newSessionDraft?.pendingWorktreeRequestId || newSessionDraft?.bootstrapPendingDirectory || newSessionDraft?.preserveDirectoryOverride) {
            return;
        }
        const valid = draftBranchItems.some((option) => option.value === selectedDraftDirectory);
        if (valid) {
            return;
        }
        setNewSessionDraftTarget({
            projectId: selectedDraftProject.id,
            directoryOverride: selectedDraftProject.path,
        });
    }, [draftBranchItems, newSessionDraft?.bootstrapPendingDirectory, newSessionDraft?.pendingWorktreeRequestId, newSessionDraft?.preserveDirectoryOverride, selectedDraftDirectory, selectedDraftProject, setNewSessionDraftTarget, showDraftTargetSelectors]);

    return {
        showDraftTargetSelectors, messageWaitsForSpace, showDesktopDraftPresentation,
        draftPresentationClassName, draftHeading, draftProjectLabel, selectedDraftProject, draftProjects,
        selectedMachineId, machineOptions, handleDraftMachineChange,
        selectedDraftDirectory, selectedDraftBranchLabel, selectedDraftBranchIsKnown,
        selectedDraftDirectoryHasUncommittedChanges, projectRootBranchOption, worktreeBranchOptions,
        spaceBranchOptions, machineBranchOptions, machineWorktreeOptions, unavailableDraftMachine, draftBranchItems, shouldShowDraftBranchSelector, handleDraftProjectChange,
        handleDraftDirectoryChange, refreshDraftTarget, handleCreateSpace, handleCreateCustomWorktree, handleCreateMachineWorktree,
        handleMobileDraftPickerChange, newSpaceProject, setNewSpaceProject,
        newWorktreeProject, setNewWorktreeProject, handleCustomWorktreeCreated,
    };
}
