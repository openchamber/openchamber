import { MachineIcon } from '@/components/icon/MachineIcon';
import { AutoExplanation } from '@/components/machine-work/MachineStateLine';
import { useMachineStateLabel } from '@/components/machine-work/useMachineStateLabel';
import { Skeleton } from '@/components/ui/skeleton';
import type { useAutoMachineTarget } from './useAutoMachineTarget';
import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { MobileOverlayPanel } from '@/components/ui/MobileOverlayPanel';
import { MobileSheetRow, MobileSheetSection } from '@/components/ui/MobileSheetList';
import {
    Select,
    SelectContent,
    SelectGroup,
    SelectItem,
    SelectLabel,
    SelectSeparator,
    SelectTrigger,
} from '@/components/ui/select';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useI18n } from '@/lib/i18n';
import { useWidthMorph } from '@/lib/motion/useSizeMorph';
import { usePopupSideOnOpen } from '@/components/ui/popup-side';
import { matchesRankQuery, rankByQuery } from '@/lib/search/fuzzySearch';
import type { DraftMachineOption, MachineTargetOption, MachineWorktreeOption } from '../state/machineTargetOptions';
import type { CreateMachineWorktree } from './MachineTargetItems';

interface DraftMachinePickerProps {
    state: ReturnType<typeof useAutoMachineTarget>;
    options: readonly DraftMachineOption[];
    selectedValue: string;
    selectedLabel: string;
    selectedUnavailable?: boolean;
    labelClassName: string;
    open: boolean;
    onOpenChange: (open: boolean, isKeydown: boolean) => void;
    onSelect: (machineId: string) => void;
    onAuto?: () => void;
    onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => void;
    finalFocus: () => HTMLElement | boolean | null | undefined;
}

const AUTO = 'auto';

function MachineRow({ option, state, mobile, selected, onClick }: {
    option?: DraftMachineOption;
    state: DraftMachinePickerProps['state'];
    mobile: boolean;
    selected: boolean;
    onClick: () => void;
}) {
    const { t } = useI18n();
    const activity = option && !option.unavailable ? state.activityFor(option.id) : undefined;
    const warning = activity?.kind === 'busy' || activity?.kind === 'disk';
    const reading = useMachineStateLabel(activity);
    const loading = option ? state.loading && !option.unavailable : state.choice === undefined;
    const name = option ? option.label : t('chat.chatInput.machines.auto');
    const disabled = !option && !state.choice;
    const content = (
        <span className="flex w-full min-w-0 items-center gap-2 text-start">
            {option ? <MachineIcon nodeId={option.id} className="size-4 shrink-0 text-muted-foreground" />
                : <Icon name="shuffle" className="size-4 shrink-0 p-px text-muted-foreground" />}
            <bdi title={name} className="min-w-0 flex-1 truncate">{name}</bdi>
            {option?.unavailable ? (
                <Icon name="alert" className="size-4 shrink-0 text-[var(--status-warning)]" aria-hidden={false} aria-label={t('chat.chatInput.machines.unavailable', { machine: name })} role="img" />
            ) : null}
            {loading ? <Skeleton aria-hidden className="h-2.5 w-16 shrink-0 bg-muted-foreground/15" /> : (
                <span className={`max-w-[calc(100%-3.5rem)] shrink-0 truncate text-end typography-micro font-normal ${warning ? 'text-[var(--status-warning)]' : 'text-muted-foreground'}`}
                    title={option ? reading : undefined}>
                    {option ? reading : <AutoExplanation choice={state.choice} />}
                </span>
            )}
        </span>
    );
    return mobile ? (
        <MobileSheetRow selected={selected} aria-pressed={option ? selected : undefined} disabled={disabled} onClick={onClick}>{content}</MobileSheetRow>
    ) : (
        <SelectItem value={option?.id ?? AUTO} label={name} disabled={disabled}
            className="data-[selected]:bg-interactive-selection [&>:first-child]:size-4 [&>:last-child]:min-w-0 [&>:last-child]:flex-1">
            {content}
        </SelectItem>
    );
}

function MachineRows({ options, state, selectedValue, onSelect, onAuto, mobile = false }: Pick<DraftMachinePickerProps, 'options' | 'state' | 'selectedValue' | 'onSelect' | 'onAuto'> & { mobile?: boolean }) {
    return <>
        {onAuto && options.some(option => !option.isLocal && !option.unavailable) ? <>
            <MachineRow state={state} mobile={mobile} selected={false} onClick={onAuto} />
            {mobile ? <div className="my-1 h-px bg-border" /> : <SelectSeparator />}
        </> : null}
        {options.map(option => (
            <MachineRow key={option.id} option={option} state={state} mobile={mobile}
                selected={option.id === selectedValue} onClick={() => onSelect(option.id)} />
        ))}
    </>;
}

export function DraftMachinePicker({
    state,
    options,
    selectedValue,
    selectedLabel,
    selectedUnavailable,
    labelClassName,
    open,
    onOpenChange,
    onSelect,
    onAuto,
    onKeyDown,
    finalFocus,
}: DraftMachinePickerProps) {
    const { t } = useI18n();
    const triggerRef = React.useRef<HTMLButtonElement>(null);
    useWidthMorph(triggerRef);
    const popupSide = usePopupSideOnOpen(open, triggerRef);

    if (options.length === 0) return null;

    return (
        <Select
            value={selectedValue}
            open={open}
            onOpenChange={(nextOpen, details) => onOpenChange(nextOpen, !nextOpen && details.event.type === 'keydown')}
            onValueChange={value => value === AUTO ? onAuto?.() : onSelect(value)}
            disableGlobalShortcuts
        >
            <Tooltip>
                <TooltipTrigger asChild>
                    <SelectTrigger
                        ref={triggerRef}
                        onKeyDown={onKeyDown}
                        aria-label={selectedLabel}
                        className="h-7 w-fit shrink-0 overflow-hidden bg-transparent dark:bg-transparent px-1.5 text-[var(--oc-text-intermediate)] hover:bg-transparent dark:hover:bg-transparent hover:text-foreground data-[popup-open]:bg-transparent dark:data-[popup-open]:bg-transparent data-[popup-open]:text-foreground"
                    >
                        <MachineIcon nodeId={selectedValue} className="size-3.5 shrink-0 text-muted-foreground" />
                        <span dir="auto" data-fit-label="machine" className={labelClassName}>{selectedLabel}</span>
                        {selectedUnavailable ? (
                            <Icon name="alert" className="size-3.5 shrink-0 text-[var(--status-warning)]" aria-hidden={false} aria-label={t('chat.chatInput.machines.unavailable', { machine: selectedLabel })} role="img" />
                        ) : null}
                    </SelectTrigger>
                </TooltipTrigger>
                <TooltipContent side="top" sideOffset={8}>
                    {selectedLabel}
                </TooltipContent>
            </Tooltip>
            <SelectContent side={popupSide} align="start" sideOffset={4} collisionAvoidance={{ side: 'none' }} constrainToMain className="w-max min-w-44 max-w-[min(20.5rem,var(--available-width))]" onKeyDown={onKeyDown} finalFocus={finalFocus}>
                <SelectGroup>
                    <SelectLabel>{t('chat.chatInput.machines.section')}</SelectLabel>
                    <MachineRows {...{ options, state, selectedValue, onSelect, onAuto }} />
                </SelectGroup>
            </SelectContent>
        </Select>
    );
}

interface MobileDraftMachineSheetProps {
    state: ReturnType<typeof useAutoMachineTarget>;
    open: boolean;
    onClose: () => void;
    options: readonly DraftMachineOption[];
    selectedValue: string;
    onSelect: (machineId: string) => void;
    onAuto?: () => void;
}

export function MobileDraftMachineSheet({
    state,
    open,
    onClose,
    options,
    selectedValue,
    onSelect,
    onAuto,
}: MobileDraftMachineSheetProps) {
    const { t } = useI18n();
    if (options.length === 0) return null;

    return (
        <MobileOverlayPanel
            open={open}
            title={t('chat.chatInput.machines.section')}
            onClose={onClose}
        >
            <MachineRows mobile {...{ options, state, selectedValue }}
                onAuto={onAuto && (() => { onClose(); onAuto(); })}
                onSelect={id => { onSelect(id); onClose(); }} />
        </MobileOverlayPanel>
    );
}

interface DraftRemoteBranchContentProps {
    remoteRoot: string | null;
    remoteTarget: MachineTargetOption | null;
    machineLabel: string;
    unavailable?: boolean;
    worktrees: readonly MachineWorktreeOption[];
    onCreateWorktree?: CreateMachineWorktree;
    onClose: () => void;
}

interface MobileDraftRemoteBranchSectionsProps extends DraftRemoteBranchContentProps {
    query: string;
    renderRow: (value: string, label: React.ReactNode, key?: string, icon?: 'git-branch' | 'worktree') => React.ReactNode;
}

export function MobileDraftRemoteBranchSections({
    remoteRoot,
    remoteTarget,
    machineLabel,
    unavailable,
    worktrees,
    onCreateWorktree,
    onClose,
    query,
    renderRow,
}: MobileDraftRemoteBranchSectionsProps) {
    const { t } = useI18n();
    const matches = (label: string) => matchesRankQuery([label], query);
    return (
        <>
            {remoteRoot && matches(remoteTarget?.label ?? machineLabel) ? (
                <MobileSheetSection title={t('chat.chatInput.projectRoot')}>
                    {renderRow(
                        remoteRoot,
                        <>
                            <span dir="auto" className="block truncate">{remoteTarget?.label ?? machineLabel}</span>
                            {remoteTarget?.startsInWorktree ? (
                                <span className="block truncate font-normal typography-micro text-muted-foreground">
                                    {t('chat.chatInput.machines.startsInWorktree', { machine: machineLabel })}
                                </span>
                            ) : null}
                        </>,
                        undefined,
                        'git-branch',
                    )}
                </MobileSheetSection>
            ) : null}
            <MobileSheetSection title={t('chat.chatInput.worktrees')}>
                {remoteRoot && onCreateWorktree && !unavailable ? (
                    <>
                        <MobileSheetRow icon="flashlight" onClick={() => { onClose(); onCreateWorktree(remoteRoot, 'quick'); }}>
                            {t('chat.chatInput.worktreeQuick')}
                        </MobileSheetRow>
                        <MobileSheetRow icon="worktree" onClick={() => { onClose(); onCreateWorktree(remoteRoot, 'custom'); }}>
                            {t('chat.chatInput.worktreeCustom')}
                        </MobileSheetRow>
                    </>
                ) : null}
                {rankByQuery(worktrees, query, (option) => [option.label])
                    .map((option) => renderRow(option.value, option.label, undefined, 'worktree'))}
            </MobileSheetSection>
        </>
    );
}
