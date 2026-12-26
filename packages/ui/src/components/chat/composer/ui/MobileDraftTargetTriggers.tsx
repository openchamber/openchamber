import { MachineIcon } from '@/components/icon/MachineIcon';
import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { useFittingLabels } from '@/hooks/useFittingLabels';
import { useI18n } from '@/lib/i18n';
import { spaceIdOfLocation } from '@/lib/locations/location';
import { LOCAL_MACHINE_ID } from '../state/machineTargetOptions';
import { getProjectDisplayLabel } from '../state/useDraftTarget';
import { DraftFolderTarget } from './DraftFolderTarget';
import { DraftKindToggle } from './DraftKindToggle';
import { MobileDraftsHerePicker } from './DraftsHerePicker';
import { ProjectIcon, type DraftTargetProps } from './DraftTargetSelectors';
import { useDraftTitle } from '../input/ComposerDraftTitle';

const FIT_ORDER = ['machine', 'branch', 'project'] as const;
const MOBILE_FIT_LABEL_CLASS = 'max-w-[min(16rem,32cqw)] truncate';
const MOBILE_FOLDED_LABEL_CLASS = 'sr-only max-w-[min(16rem,32cqw)]';
const TRIGGER_CLASS = 'oc-control-focus inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-md px-1.5 typography-micro font-medium text-[var(--oc-text-intermediate)] outline-none hover:text-foreground';

export function MobileDraftTargetTriggers(
    props: Pick<DraftTargetProps, 'selectedMachineId' | 'machineOptions' | 'selectedProject' | 'selectedDirectory' | 'selectedBranchLabel' | 'worktreeBranchOptions' | 'machineWorktreeOptions' | 'hasUncommittedChanges' | 'showBranchSelector' | 'theme'>
        & { heading?: string; onOpenPicker: (picker: 'machine' | 'project' | 'branch') => void },
) {
    const { t } = useI18n();
    const rowRef = React.useRef<HTMLDivElement>(null);
    const folded = useFittingLabels(rowRef, FIT_ORDER);
    const labelClass = (key: typeof FIT_ORDER[number]) => (folded.has(key) ? MOBILE_FOLDED_LABEL_CLASS : MOBILE_FIT_LABEL_CLASS);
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
    const { inline, noProject, projectClass, projectName, renderTitle } = useDraftTitle({ heading: props.heading, mobile: true, selectedProject });
    const projectLabel = selectedProject.kind === 'chat'
        ? t(noProject ? 'chat.chatInput.noProject' : 'chat.chatInput.chooseProject')
        : getProjectDisplayLabel(selectedProject);
    const branchLabel = selectedBranchLabel ?? t('chat.chatInput.branch');

    const machine = machineOptions.length > 0 ? (
                <button
                    type="button"
                    aria-label={selectedMachineLabel}
                    className={TRIGGER_CLASS}
                    onClick={() => onOpenPicker('machine')}
                >
                    <MachineIcon nodeId={selectedMachineValue} className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    <span dir="auto" data-fit-label="machine" className={labelClass('machine')}>{selectedMachineLabel}</span>
                    {selectedMachine?.unavailable ? (
                        <span className="size-1.5 shrink-0 rounded-full bg-[var(--status-warning)]" aria-hidden="true" />
                    ) : null}
                    <Icon name="arrow-down-s" className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                </button>
            ) : null;
    const project = (
            <button
                type="button"
                aria-label={projectLabel}
                className={projectClass ?? TRIGGER_CLASS}
                onClick={() => onOpenPicker('project')}
            >
                {noProject ? projectLabel : inline ? projectName(projectLabel) : <>
                    <ProjectIcon project={selectedProject} theme={theme} />
                    <span dir="auto" data-fit-label="project" className={labelClass('project')}>{projectLabel}</span>
                    <Icon name="arrow-down-s" className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                </>}
            </button>
    );
    const branch = showBranchSelector ? (
                <button
                    type="button"
                    aria-label={hasUncommittedChanges
                        ? `${branchLabel} · ${t('chat.draftDirtyNotice.shortLabel')}`
                        : branchLabel}
                    className={inline ? 'oc-control-focus inline-flex h-9 max-w-full items-center gap-1.5 rounded-md px-1.5 typography-meta text-muted-foreground outline-none hover:text-foreground' : TRIGGER_CLASS}
                    onClick={() => onOpenPicker('branch')}
                >
                    <Icon name={selectedIsSpace ? 'instance' : selectedIsWorktree ? 'worktree' : 'git-branch'} className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    <span dir="auto" data-fit-label="branch" className={inline ? 'truncate' : labelClass('branch')}>{branchLabel}</span>
                    {hasUncommittedChanges ? (
                        <span className="size-1.5 shrink-0 rounded-full bg-[var(--status-warning)]" aria-hidden="true" />
                    ) : null}
                    <Icon name="arrow-down-s" className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                </button>
            ) : null;
    return (
        <>
        {renderTitle(project, branch)}
        <div ref={rowRef} className="@container mb-1.5 flex min-w-0 items-center gap-x-1 overflow-hidden px-0.5">
            {machine}
            {!projectClass && project}
            {!inline && branch}
            <DraftFolderTarget />
            <div className="ms-auto flex shrink-0 items-center gap-1">
                <MobileDraftsHerePicker />
                <DraftKindToggle compact />
            </div>
        </div>
        </>
    );
}
