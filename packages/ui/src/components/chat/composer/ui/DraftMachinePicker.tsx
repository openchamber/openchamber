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
import { WorktreeCreateActions, type CreateMachineWorktree } from './MachineTargetItems';

interface DraftMachinePickerProps {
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

export function DraftMachinePicker({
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
            onValueChange={onSelect}
            disableGlobalShortcuts
        >
            <Tooltip>
                <TooltipTrigger asChild>
                    <SelectTrigger
                        ref={triggerRef}
                        onKeyDown={onKeyDown}
                        aria-label={selectedLabel}
                        className="h-7 w-fit shrink-0 overflow-hidden bg-transparent dark:bg-transparent shadow-none px-1.5 hover:[background-image:none] data-[popup-open]:[background-image:none]"
                    >
                        <Icon name="server" className="size-3.5 shrink-0 text-muted-foreground" />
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
            <SelectContent side={popupSide} align="start" sideOffset={4} collisionAvoidance={{ side: 'none' }} constrainToMain className="w-max min-w-44" onKeyDown={onKeyDown} finalFocus={finalFocus}>
                <SelectGroup>
                    <SelectLabel>{t('chat.chatInput.machines.section')}</SelectLabel>
                    {onAuto && options.some((option) => !option.isLocal && !option.unavailable) ? (
                        <button
                            type="button"
                            className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-start typography-ui-label hover:bg-[var(--interactive-hover)]"
                            onPointerDown={(event) => { event.stopPropagation(); }}
                            onClick={(event) => { event.preventDefault(); event.stopPropagation(); onOpenChange(false, false); onAuto(); }}
                        >
                            <Icon name="shuffle" className="size-4 shrink-0 text-muted-foreground" />
                            {t('chat.chatInput.machines.auto')}
                        </button>
                    ) : null}
                    {options.map((option) => (
                        <SelectItem key={option.id} value={option.id} className="max-w-[20rem] truncate">
                            <span className="inline-flex min-w-0 items-center gap-1.5">
                                <Icon name="server" className="size-3.5 shrink-0 text-muted-foreground" />
                                <span dir="auto" className="truncate">{option.label}</span>
                                {option.unavailable ? (
                                    <Icon name="alert" className="size-3.5 shrink-0 text-[var(--status-warning)]" aria-hidden={false} aria-label={t('chat.chatInput.machines.unavailable', { machine: option.label })} role="img" />
                                ) : null}
                            </span>
                        </SelectItem>
                    ))}
                </SelectGroup>
            </SelectContent>
        </Select>
    );
}

interface MobileDraftMachineSheetProps {
    open: boolean;
    onClose: () => void;
    options: readonly DraftMachineOption[];
    selectedValue: string;
    onSelect: (machineId: string) => void;
    onAuto?: () => void;
}

export function MobileDraftMachineSheet({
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
            {onAuto && options.some((option) => !option.isLocal && !option.unavailable) ? (
                <MobileSheetRow
                    icon="shuffle"
                    onClick={() => {
                        onClose();
                        onAuto();
                    }}
                >
                    {t('chat.chatInput.machines.auto')}
                </MobileSheetRow>
            ) : null}
            {options.map((option) => (
                <MobileSheetRow
                    key={option.id}
                    icon="server"
                    selected={option.id === selectedValue}
                    onClick={() => {
                        onSelect(option.id);
                        onClose();
                    }}
                >
                    {option.unavailable
                        ? t('chat.chatInput.machines.unavailableShort', { machine: option.label })
                        : option.label}
                </MobileSheetRow>
            ))}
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

export function DraftRemoteBranchContent({
    remoteRoot,
    remoteTarget,
    machineLabel,
    unavailable,
    worktrees,
    onCreateWorktree,
    onClose,
}: DraftRemoteBranchContentProps) {
    const { t } = useI18n();
    return (
        <>
            {remoteRoot ? (
                <SelectGroup>
                    <SelectLabel>{t('chat.chatInput.projectRoot')}</SelectLabel>
                    <SelectItem value={remoteRoot} className="max-w-[24rem] truncate">
                        <span className="flex min-w-0 flex-col">
                            <span className="truncate">{remoteTarget?.label ?? machineLabel}</span>
                            {remoteTarget?.startsInWorktree ? (
                                <span className="truncate typography-micro text-muted-foreground">{t('chat.chatInput.machines.startsInWorktree', { machine: machineLabel })}</span>
                            ) : null}
                        </span>
                    </SelectItem>
                </SelectGroup>
            ) : null}
            {remoteRoot && onCreateWorktree && !unavailable ? (
                <>
                    <SelectSeparator />
                    <WorktreeCreateActions
                        className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-start typography-ui-label hover:bg-[var(--interactive-hover)]"
                        machine={machineLabel}
                        onQuick={() => { onClose(); onCreateWorktree(remoteRoot, 'quick'); }}
                        onCustom={() => { onClose(); onCreateWorktree(remoteRoot, 'custom'); }}
                    />
                </>
            ) : null}
            {worktrees.length > 0 ? (
                <>
                    <SelectSeparator />
                    <SelectGroup>
                        <SelectLabel>{t('chat.chatInput.worktrees')}</SelectLabel>
                        {worktrees.map((worktree) => (
                            <SelectItem key={worktree.value} value={worktree.value} className="max-w-[24rem] truncate">
                                <span className="inline-flex min-w-0 items-center gap-1.5">
                                    <Icon name="worktree" className="size-3.5 shrink-0 text-muted-foreground" />
                                    <span dir="auto" className="truncate">{worktree.label}</span>
                                </span>
                            </SelectItem>
                        ))}
                    </SelectGroup>
                </>
            ) : null}
        </>
    );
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
