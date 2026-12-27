import React from 'react';
import { Popover } from '@base-ui/react/popover';

import { Icon } from '@/components/icon/Icon';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { TooltipLabelWithShortcut } from '@/components/ui/action-toolbar';
import { dropdownMenuPopupClass } from '@/components/ui/dropdown-menu.styles';
import { INLINE_DROPDOWN_TRIGGER_CLASS } from '@/components/ui/dropdown-trigger';
import { GlassRedrawGuard } from '@/components/ui/glass-redraw-guard';
import { commandSearchAtBottomClass, usePopupSideOnOpen } from '@/components/ui/popup-side';
import { handleDropdownNavigationKey } from '@/components/ui/dropdown-navigation';
import { useVirtualRows } from '@/hooks/useVirtualRows';
import { useI18n } from '@/lib/i18n';
import { isIMECompositionEvent } from '@/lib/ime';
import { matchesRankQuery, rankByQuery } from '@/lib/search/fuzzySearch';
import { cn } from '@/lib/utils';
import { findIntegrateCheckout } from '@/lib/worktrees/integrateCheckouts';
import { usePopupContainers } from './usePopupContainers';
import { WorktreeCreateActions, type CreateMachineWorktree } from './MachineTargetItems';
import type { MachineTargetOption, MachineWorktreeOption } from '../state/machineTargetOptions';

const ROW_HEIGHT = 32;
const ACTION_CLASS = 'flex min-h-7 w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-start typography-meta hover:bg-interactive-hover focus-visible:bg-interactive-hover focus-visible:outline-none pointer-coarse:py-1.5 forced-colors:focus-visible:outline-solid forced-colors:focus-visible:outline-1 forced-colors:focus-visible:-outline-offset-1';

export interface DraftBranchOption {
    value: string;
    label: string;
    pending?: boolean;
}

type Section = 'root' | 'worktrees' | 'unknown' | 'spaces';

interface Row {
    value: string;
    label: string;
    section: Section;
    pending?: boolean;
    note?: string;
}

export interface DraftRemoteBranches {
    root: string | null;
    target: MachineTargetOption | null;
    machineLabel: string;
    unavailable?: boolean;
    worktrees: readonly MachineWorktreeOption[];
    onCreateWorktree?: CreateMachineWorktree;
}

export interface DraftBranchPickerProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    triggerRef: React.RefObject<HTMLButtonElement | null>;
    getComposerInput: () => HTMLElement | null | undefined;
    selectedValue: string;
    selectedDirectory: string | null;
    selectedBranchLabel: string | null;
    selectedBranchIsKnown: boolean;
    selectedIsSpace: boolean;
    selectedIsWorktree: boolean;
    hasUncommittedChanges: boolean;
    centered?: boolean;
    labelFolded: boolean;
    labelClassName: string;
    shortcut: string;
    projectRootBranchOption: DraftBranchOption | null;
    worktreeBranchOptions: readonly DraftBranchOption[];
    spaceBranchOptions: readonly DraftBranchOption[];
    remote: DraftRemoteBranches | null;
    onSelect: (directory: string) => void;
    onRefresh?: () => void;
    onCreateQuickWorktree: () => void;
    onCreateCustomWorktree?: () => void;
    onCreateSpace?: () => void;
}

type ListItem =
    | { kind: 'heading'; key: string; label: string }
    | { kind: 'row'; key: string; row: Row };

export function DraftBranchPicker(props: DraftBranchPickerProps) {
    const {
        open,
        onOpenChange,
        triggerRef,
        getComposerInput,
        selectedValue,
        selectedDirectory,
        selectedBranchLabel,
        selectedBranchIsKnown,
        selectedIsSpace,
        selectedIsWorktree,
        hasUncommittedChanges,
        centered,
        labelFolded,
        labelClassName,
        shortcut,
        projectRootBranchOption,
        worktreeBranchOptions,
        spaceBranchOptions,
        remote,
        onSelect,
        onRefresh,
        onCreateQuickWorktree,
        onCreateCustomWorktree,
        onCreateSpace,
    } = props;
    const { t } = useI18n();
    const [focusReturn, setFocusReturn] = React.useState(false);
    const searchRef = React.useRef<HTMLInputElement>(null);
    const popup = usePopupContainers();
    const popupSide = usePopupSideOnOpen(open, triggerRef);

    const handleOpenChange = (next: boolean, reason?: string) => {
        if (next) {
            setFocusReturn(false);
            onRefresh?.();
        } else {
            setFocusReturn(reason === 'escape-key');
        }
        onOpenChange(next);
    };

    const close = (returnFocus: boolean) => {
        handleOpenChange(false);
        setFocusReturn(returnFocus);
    };

    return (
        <Popover.Root
            open={open}
            onOpenChange={(next, eventDetails) => handleOpenChange(next, eventDetails?.reason)}
            onOpenChangeComplete={(isOpen) => {
                if (!isOpen && focusReturn) {
                    (getComposerInput() ?? triggerRef.current)?.focus();
                    setFocusReturn(false);
                }
                if (isOpen) searchRef.current?.focus();
            }}
        >
            <Tooltip>
                <TooltipTrigger asChild>
                    <Popover.Trigger
                        ref={triggerRef}
                        aria-haspopup="dialog"
                        aria-label={selectedBranchLabel ?? t('chat.chatInput.branch')}
                        className={cn(
                            INLINE_DROPDOWN_TRIGGER_CLASS,
                            'flex h-7 w-fit shrink-0 gap-1.5 overflow-hidden px-1.5 typography-ui-label whitespace-nowrap text-[var(--oc-text-intermediate)] hover:text-foreground data-[popup-open]:text-foreground',
                            centered && 'max-w-full text-muted-foreground',
                        )}
                        onPointerDownCapture={(event) => popup.sync(event.currentTarget)}
                        onFocusCapture={(event) => popup.sync(event.currentTarget)}
                    >
                        {centered || selectedIsSpace || labelFolded ? (
                            <Icon
                                data-fit-folded={selectedIsSpace ? undefined : 'branch'}
                                name={selectedIsSpace ? 'instance' : selectedIsWorktree ? 'worktree' : 'git-branch'}
                                className="size-3.5 shrink-0 text-muted-foreground"
                                aria-label={selectedIsSpace ? t('sessions.sidebar.group.space') : undefined}
                            />
                        ) : null}
                        <span data-fit-label="branch" className={cn('min-w-0 flex-1 truncate', labelClassName)}>
                            {selectedBranchLabel ?? t('chat.chatInput.branch')}
                        </span>
                        {hasUncommittedChanges ? (
                            <span className="size-1.5 shrink-0 rounded-full bg-[var(--status-warning)]" role="img" aria-label={t('chat.draftDirtyNotice.label')} />
                        ) : null}
                        <Icon name="arrow-down-s" className="size-4 shrink-0 text-muted-foreground" />
                    </Popover.Trigger>
                </TooltipTrigger>
                <TooltipContent side="top" sideOffset={8} className="max-w-72">
                    <TooltipLabelWithShortcut label={selectedBranchLabel ?? t('chat.chatInput.branch')} shortcut={shortcut} />
                    {hasUncommittedChanges ? <span className="block whitespace-pre-line">{t('chat.draftDirtyNotice.tooltip')}</span> : null}
                </TooltipContent>
            </Tooltip>
            <Popover.Portal container={popup.container ?? undefined}>
                <Popover.Positioner
                    side={popupSide}
                    align={centered ? 'center' : 'start'}
                    sideOffset={4}
                    collisionAvoidance={{ side: 'none' }}
                    collisionBoundary={popup.collisionBoundary ?? undefined}
                    className="app-region-no-drag z-50"
                >
                    <Popover.Popup
                        role="dialog"
                        aria-label={t('chat.chatInput.branch')}
                        className={cn(dropdownMenuPopupClass, 'flex w-72 max-w-[calc(100vw-2rem)] flex-col p-0')}
                        initialFocus={false}
                        finalFocus={false}
                    >
                        <BranchPickerPanel
                            searchRef={searchRef}
                            searchAtBottom={popupSide === 'top'}
                            selectedValue={selectedValue}
                            selectedDirectory={selectedDirectory}
                            selectedBranchLabel={selectedBranchLabel}
                            selectedBranchIsKnown={selectedBranchIsKnown}
                            projectRootBranchOption={projectRootBranchOption}
                            worktreeBranchOptions={worktreeBranchOptions}
                            spaceBranchOptions={spaceBranchOptions}
                            remote={remote}
                            onPick={(value) => {
                                onSelect(value);
                                close(true);
                            }}
                            onAction={(action) => {
                                close(false);
                                action();
                            }}
                            onCreateQuickWorktree={onCreateQuickWorktree}
                            onCreateCustomWorktree={onCreateCustomWorktree}
                            onCreateSpace={onCreateSpace}
                        />
                        <GlassRedrawGuard />
                    </Popover.Popup>
                </Popover.Positioner>
            </Popover.Portal>
        </Popover.Root>
    );
}

interface BranchPickerPanelProps {
    searchRef: React.RefObject<HTMLInputElement | null>;
    searchAtBottom: boolean;
    selectedValue: string;
    selectedDirectory: string | null;
    selectedBranchLabel: string | null;
    selectedBranchIsKnown: boolean;
    projectRootBranchOption: DraftBranchOption | null;
    worktreeBranchOptions: readonly DraftBranchOption[];
    spaceBranchOptions: readonly DraftBranchOption[];
    remote: DraftRemoteBranches | null;
    onPick: (value: string) => void;
    onAction: (action: () => void) => void;
    onCreateQuickWorktree: () => void;
    onCreateCustomWorktree?: () => void;
    onCreateSpace?: () => void;
}

function BranchPickerPanel(props: BranchPickerPanelProps) {
    const {
        searchRef,
        searchAtBottom,
        selectedValue,
        selectedDirectory,
        selectedBranchLabel,
        selectedBranchIsKnown,
        projectRootBranchOption,
        worktreeBranchOptions,
        spaceBranchOptions,
        remote,
        onPick,
        onAction,
        onCreateQuickWorktree,
        onCreateCustomWorktree,
        onCreateSpace,
    } = props;
    const { t } = useI18n();
    const [query, setQuery] = React.useState('');
    const [activeValue, setActiveValue] = React.useState<string | null>(selectedValue);

    const rows = React.useMemo<Row[]>(() => {
        const matches = (label: string) => matchesRankQuery([label], query);
        const ranked = (options: readonly DraftBranchOption[], section: Section): Row[] =>
            rankByQuery(options, query, (option) => [option.label]).map((option) => ({ ...option, section }));
        if (remote) {
            const rootLabel = remote.target?.label ?? remote.machineLabel;
            return [
                ...(remote.root && matches(rootLabel) ? [{
                    value: remote.root,
                    label: rootLabel,
                    section: 'root' as const,
                    note: remote.target?.startsInWorktree ? t('chat.chatInput.machines.startsInWorktree', { machine: remote.machineLabel }) : undefined,
                }] : []),
                ...ranked(remote.worktrees, 'worktrees'),
            ];
        }
        const unknownLabel = selectedBranchLabel ?? '';
        const showUnknown = selectedDirectory !== null
            && !selectedBranchIsKnown
            && !findIntegrateCheckout(selectedDirectory)
            && matches(unknownLabel);
        return [
            ...(projectRootBranchOption && matches(projectRootBranchOption.label) ? [{ ...projectRootBranchOption, section: 'root' as const }] : []),
            ...ranked(worktreeBranchOptions, 'worktrees'),
            ...(showUnknown && selectedDirectory ? [{ value: selectedDirectory, label: unknownLabel, section: 'unknown' as const }] : []),
            ...ranked(spaceBranchOptions, 'spaces'),
        ];
    }, [query, remote, projectRootBranchOption, worktreeBranchOptions, spaceBranchOptions, selectedDirectory, selectedBranchIsKnown, selectedBranchLabel, t]);

    const items = React.useMemo<ListItem[]>(() => {
        const sectionHeading = (section: Section) => {
            if (section === 'root') return t('chat.chatInput.projectRoot');
            if (section === 'worktrees') return t('chat.chatInput.worktrees');
            if (section === 'spaces') return t('spaces.picker.section');
            return null;
        };
        const result: ListItem[] = [];
        let section: Section | null = null;
        for (const row of rows) {
            if (row.section !== section) {
                section = row.section;
                const heading = sectionHeading(section);
                if (heading) result.push({ kind: 'heading', key: `heading:${section}`, label: heading });
            }
            result.push({ kind: 'row', key: `row:${row.value}`, row });
        }
        return result;
    }, [rows, t]);

    const activeRow = (activeValue !== null && rows.some((row) => row.value === activeValue) ? activeValue : rows[0]?.value) ?? null;
    const activeIndex = activeRow === null ? -1 : items.findIndex((item) => item.kind === 'row' && item.row.value === activeRow);

    const [initialOffset] = React.useState(() => Math.max(0, activeIndex) * ROW_HEIGHT);
    const { listRef, virtualItems, totalSize, measureElement, scrollToIndex } = useVirtualRows({
        count: items.length,
        rowHeight: ROW_HEIGHT,
        itemKey: (index) => items[index]?.key ?? index,
        initialOffset,
    });

    const changeQuery = (next: string) => {
        setQuery(next);
        setActiveValue(null);
        if (listRef.current) listRef.current.scrollTop = 0;
    };

    const activate = (value: string) => {
        setActiveValue(value);
        const index = items.findIndex((item) => item.kind === 'row' && item.row.value === value);
        if (index >= 0) scrollToIndex(index);
    };

    const move = (delta: 1 | -1) => {
        if (rows.length === 0) return;
        const current = rows.findIndex((row) => row.value === activeRow);
        const next = rows[Math.max(0, Math.min(rows.length - 1, current + delta))];
        if (next) activate(next.value);
    };

    const remoteRoot = remote?.root ?? null;
    const createOnMachine = remote && remoteRoot && remote.onCreateWorktree && !remote.unavailable ? remote.onCreateWorktree : null;
    const listId = React.useId();
    const optionId = (index: number) => `${listId}-option-${index}`;
    const runAction = (action: () => void) => () => onAction(action);

    return (
        <div
            data-slot="command"
            style={{ color: 'var(--surface-elevated-foreground)' }}
            className={cn('oc-surface-elevated flex min-h-0 w-full flex-1 flex-col overflow-hidden rounded-xl', searchAtBottom && commandSearchAtBottomClass)}
        >
            <div data-slot="command-input-wrapper" className="flex h-8 items-center gap-2 border-b px-3">
                <Icon name="search" className="size-4 shrink-0 text-muted-foreground" />
                <input
                    ref={searchRef}
                    type="text"
                    role="combobox"
                    data-slot="command-input"
                    aria-label={t('chat.chatInput.draftPicker.searchBranches')}
                    aria-expanded
                    aria-controls={listId}
                    aria-activedescendant={activeIndex >= 0 ? optionId(activeIndex) : undefined}
                    aria-autocomplete="list"
                    placeholder={t('chat.chatInput.draftPicker.searchBranches')}
                    value={query}
                    onChange={(event) => changeQuery(event.target.value)}
                    onKeyDown={(event) => {
                        if (isIMECompositionEvent(event)) {
                            event.stopPropagation();
                            return;
                        }
                        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                            event.preventDefault();
                            event.stopPropagation();
                            move(event.key === 'ArrowDown' ? 1 : -1);
                            return;
                        }
                        if (event.key === 'Enter') {
                            event.preventDefault();
                            event.stopPropagation();
                            if (activeRow !== null) onPick(activeRow);
                            return;
                        }
                        handleDropdownNavigationKey(event, (key) => move(key === 'ArrowDown' ? 1 : -1));
                    }}
                    className="placeholder:text-muted-foreground flex h-8 min-w-0 flex-1 rounded-lg bg-transparent py-2 typography-meta outline-none focus-visible:outline-none"
                />
            </div>
            {!remote || createOnMachine ? (
                <div className="px-1 pt-1">
                    {remote && createOnMachine && remoteRoot ? (
                        <WorktreeCreateActions
                            className={ACTION_CLASS}
                            machine={remote.machineLabel}
                            onQuick={runAction(() => createOnMachine(remoteRoot, 'quick'))}
                            onCustom={runAction(() => createOnMachine(remoteRoot, 'custom'))}
                        />
                    ) : (
                        <WorktreeCreateActions
                            className={ACTION_CLASS}
                            onQuick={runAction(onCreateQuickWorktree)}
                            onCustom={onCreateCustomWorktree ? runAction(onCreateCustomWorktree) : undefined}
                        />
                    )}
                </div>
            ) : null}
            <div
                ref={listRef}
                id={listId}
                role="listbox"
                aria-label={t('chat.chatInput.branch')}
                className="max-h-[min(600px,calc(100vh-10rem))] min-h-0 overflow-y-auto overflow-x-hidden p-1"
            >
                {rows.length === 0 ? (
                    <div role="status" className="px-3 py-6 text-center typography-ui-label text-muted-foreground">
                        {t('chat.chatInput.draftPicker.noBranchesFound')}
                    </div>
                ) : (
                    <div className="relative w-full" style={{ height: totalSize }}>
                        {virtualItems.map((virtualItem) => {
                            const item = items[virtualItem.index];
                            if (!item) return null;
                            return (
                                <div
                                    key={virtualItem.key}
                                    data-index={virtualItem.index}
                                    ref={measureElement}
                                    className="absolute inset-s-0 top-0 w-full"
                                    style={{ transform: `translateY(${virtualItem.start}px)` }}
                                >
                                    {item.kind === 'heading' ? (
                                        <div role="presentation" className="px-2 py-1.5 typography-meta font-medium text-muted-foreground">
                                            {item.label}
                                        </div>
                                    ) : (
                                        <BranchRow
                                            id={optionId(virtualItem.index)}
                                            row={item.row}
                                            remote={remote !== null}
                                            active={item.row.value === activeRow}
                                            current={item.row.value === selectedValue}
                                            onHover={() => setActiveValue(item.row.value)}
                                            onPick={() => onPick(item.row.value)}
                                        />
                                    )}
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>
            {!remote && onCreateSpace ? (
                <div className="px-1 pb-1">
                    <button
                        type="button"
                        className={ACTION_CLASS}
                        onKeyDown={(event) => { if (event.key === 'Enter') event.stopPropagation(); }}
                        onClick={runAction(onCreateSpace)}
                    >
                        <Icon name="add" className="size-4 shrink-0 text-muted-foreground" />
                        {t('spaces.picker.new')}
                    </button>
                </div>
            ) : null}
        </div>
    );
}

function BranchRow({ id, row, remote, active, current, onHover, onPick }: {
    id: string;
    row: Row;
    remote: boolean;
    active: boolean;
    current: boolean;
    onHover: () => void;
    onPick: () => void;
}) {
    return (
        <div
            id={id}
            role="option"
            aria-selected={active}
            aria-current={current ? true : undefined}
            data-value={row.value}
            onPointerMove={active ? undefined : onHover}
            onMouseDown={(event) => event.preventDefault()}
            onClick={onPick}
            className={cn(
                'relative flex min-h-7 max-w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1 typography-meta outline-hidden select-none hover:bg-interactive-hover pointer-coarse:py-1.5',
                active && 'bg-interactive-hover forced-colors:outline-solid forced-colors:outline-1 forced-colors:-outline-offset-1',
            )}
        >
            {row.section === 'spaces' || (remote && row.section === 'worktrees') ? (
                <Icon name={row.section === 'spaces' ? 'instance' : 'worktree'} className="size-3.5 shrink-0 text-muted-foreground" />
            ) : null}
            <span className="flex min-w-0 flex-1 flex-col">
                <span dir="auto" className="truncate">{row.pending ? '⏳ ' : ''}{row.label}</span>
                {row.note ? <span className="truncate typography-micro text-muted-foreground">{row.note}</span> : null}
            </span>
            {current ? <Icon name="check" className="size-4 shrink-0 text-muted-foreground" /> : null}
        </div>
    );
}
