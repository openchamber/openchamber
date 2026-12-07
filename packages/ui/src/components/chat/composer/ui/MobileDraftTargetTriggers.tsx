import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { useI18n } from '@/lib/i18n';
import { spaceIdOfLocation } from '@/lib/locations/location';
import { LOCAL_MACHINE_ID } from '../state/machineTargetOptions';
import { getProjectDisplayLabel } from '../state/useDraftTarget';
import { DraftFolderTarget } from './DraftFolderTarget';
import { DraftKindToggle } from './DraftKindToggle';
import { MobileDraftsHerePicker } from './DraftsHerePicker';
import { ProjectIcon, type DraftTargetProps } from './DraftTargetSelectors';

export function MobileDraftTargetTriggers(
    props: Pick<DraftTargetProps, 'selectedMachineId' | 'machineOptions' | 'selectedProject' | 'selectedDirectory' | 'selectedBranchLabel' | 'worktreeBranchOptions' | 'machineWorktreeOptions' | 'hasUncommittedChanges' | 'showBranchSelector' | 'theme'>
        & { onOpenPicker: (picker: 'machine' | 'project' | 'branch') => void },
) {
    const { t } = useI18n();
    const {
        selectedMachineId = null,
        machineOptions = [],
        selectedProject,
        selectedDirectory,
        selectedBranchLabel,
        hasUncommittedChanges,
        showBranchSelector,
        theme,
        onOpenPicker,
    } = props;
    const selectedIsSpace = spaceIdOfLocation(selectedDirectory) !== null;
    const selectedIsWorktree = selectedDirectory !== null && [...props.worktreeBranchOptions, ...(props.machineWorktreeOptions ?? [])].some((option) => option.value === selectedDirectory);
    const selectedMachineValue = selectedMachineId ?? LOCAL_MACHINE_ID;
    const selectedMachine = machineOptions.find((option) => option.id === selectedMachineValue) ?? null;
    const selectedMachineLabel = selectedMachine?.label ?? t('chat.chatInput.machines.thisComputer');
    const projectAriaLabel = selectedProject.kind === 'chat'
        ? t('chat.chatInput.chooseProject')
        : getProjectDisplayLabel(selectedProject);

    return (
        <div className="mb-1.5 flex min-w-0 items-center gap-x-1 px-0.5">
            {machineOptions.length > 0 ? (
                <button
                    type="button"
                    aria-label={selectedMachineLabel}
                    className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-0.5 rounded-lg px-1.5 text-foreground/80 hover:bg-[var(--interactive-hover)]"
                    onClick={() => onOpenPicker('machine')}
                >
                    <Icon name="server" className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    {selectedMachine?.unavailable ? (
                        <span className="size-1.5 shrink-0 rounded-full bg-[var(--status-warning)]" aria-hidden="true" />
                    ) : null}
                    <Icon name="arrow-down-s" className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                </button>
            ) : null}
            <button
                type="button"
                aria-label={projectAriaLabel}
                className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-0.5 rounded-lg px-1.5 text-foreground/80 hover:bg-[var(--interactive-hover)]"
                onClick={() => onOpenPicker('project')}
            >
                <ProjectIcon project={selectedProject} theme={theme} />
                <Icon name="arrow-down-s" className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            </button>
            {showBranchSelector ? (
                <button
                    type="button"
                    aria-label={hasUncommittedChanges
                        ? `${selectedBranchLabel ?? t('chat.chatInput.branch')} · ${t('chat.draftDirtyNotice.shortLabel')}`
                        : (selectedBranchLabel ?? t('chat.chatInput.branch'))}
                    className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-0.5 rounded-lg px-1.5 text-foreground/80 hover:bg-[var(--interactive-hover)]"
                    onClick={() => onOpenPicker('branch')}
                >
                    <Icon name={selectedIsSpace ? 'instance' : selectedIsWorktree ? 'worktree' : 'git-branch'} className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    {hasUncommittedChanges ? (
                        <span className="size-1.5 shrink-0 rounded-full bg-[var(--status-warning)]" aria-hidden="true" />
                    ) : null}
                    <Icon name="arrow-down-s" className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                </button>
            ) : null}
            <DraftFolderTarget />
            <div className="ms-auto flex shrink-0 items-center gap-1">
                <MobileDraftsHerePicker />
                <DraftKindToggle compact />
            </div>
        </div>
    );
}
