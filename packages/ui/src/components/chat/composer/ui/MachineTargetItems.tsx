import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { MobileSheetRow, MobileSheetSection } from '@/components/ui/MobileSheetList';
import { SelectGroup, SelectItem, SelectLabel, SelectSeparator } from '@/components/ui/select';
import { useI18n } from '@/lib/i18n';
import { matchesRankQuery, rankByQuery } from '@/lib/search/fuzzySearch';
import type { MachineTargetOption, MachineWorktreeOption } from '../state/machineTargetOptions';

export type CreateMachineWorktree = (root: string, kind: 'quick' | 'custom') => void;

export function WorktreeCreateActions({ onQuick, onCustom, className, machine }: {
    onQuick: () => void;
    onCustom?: () => void;
    className: string;
    machine?: string;
}) {
    const { t } = useI18n();
    const press = (action: () => void) => ({
        onPointerDown: (event: React.PointerEvent) => { event.stopPropagation(); },
        onClick: (event: React.MouseEvent) => { event.preventDefault(); event.stopPropagation(); action(); },
    });
    return (
        <>
            <button type="button" className={className} aria-label={machine ? t('chat.chatInput.machines.worktreeQuickOn', { machine }) : undefined} {...press(onQuick)}>
                <Icon name="flashlight" className="size-4 shrink-0 text-muted-foreground" />
                {t('chat.chatInput.worktreeQuick')}
            </button>
            {onCustom ? (
                <button type="button" className={className} aria-label={machine ? t('chat.chatInput.machines.worktreeCustomOn', { machine }) : undefined} {...press(onCustom)}>
                    <Icon name="git-branch" className="size-4 shrink-0 text-muted-foreground" />
                    {t('chat.chatInput.worktreeCustom')}
                </button>
            ) : null}
        </>
    );
}

const worktreesOf = (worktrees: readonly MachineWorktreeOption[], root: string) => worktrees.filter((option) => option.root === root);

export function MachineTargetGroup({ machines, worktrees, onCreate, onAuto, onClose, actionClassName }: {
    machines: readonly MachineTargetOption[];
    worktrees: readonly MachineWorktreeOption[];
    onCreate?: CreateMachineWorktree;
    onAuto?: () => void;
    onClose: () => void;
    actionClassName: string;
}) {
    const { t } = useI18n();
    if (machines.length === 0) return null;
    return (
        <>
            <SelectSeparator />
            <SelectGroup>
                <SelectLabel>{t('chat.chatInput.machines.section')}</SelectLabel>
                {onAuto && machines.some((option) => !option.unavailable) ? (
                    <button
                        type="button"
                        className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-start typography-ui-label hover:bg-[var(--interactive-hover)]"
                        onPointerDown={(event) => { event.stopPropagation(); }}
                        onClick={(event) => { event.preventDefault(); event.stopPropagation(); onClose(); onAuto(); }}
                    >
                        <Icon name="shuffle" className="size-4 shrink-0 text-muted-foreground" />
                        {t('chat.chatInput.machines.auto')}
                    </button>
                ) : null}
                {machines.map((option) => (
                    <React.Fragment key={option.value}>
                        <SelectItem value={option.value} className="max-w-[24rem] truncate">
                            <span className="flex min-w-0 flex-col">
                                <span className="inline-flex min-w-0 items-center gap-1.5">
                                    <Icon name="computer" className="size-3.5 shrink-0 text-muted-foreground" />
                                    <span dir="auto" className="truncate">{option.label}</span>
                                    {option.unavailable ? <Icon name="alert" className="size-3.5 shrink-0 text-[var(--status-warning)]" aria-hidden={false} aria-label={t('chat.chatInput.machines.unavailable', { machine: option.label })} role="img" /> : null}
                                    {option.missing ? <span className="shrink-0 typography-micro text-muted-foreground">{t('machineWork.move.projectMissing')}</span> : null}
                                </span>
                                {option.startsInWorktree && <span className="truncate typography-micro text-muted-foreground">{t('chat.chatInput.machines.startsInWorktree', { machine: option.label })}</span>}
                            </span>
                        </SelectItem>
                        {worktreesOf(worktrees, option.value).map((worktree) => (
                            <SelectItem key={worktree.value} value={worktree.value} className="max-w-[24rem] truncate ps-6">
                                <span className="inline-flex min-w-0 items-center gap-1.5">
                                    <Icon name="git-branch" className="size-3.5 shrink-0 text-muted-foreground" />
                                    <span dir="auto" className="truncate">{worktree.label}</span>
                                </span>
                            </SelectItem>
                        ))}
                        {onCreate && !option.unavailable && !option.missing ? (
                            <WorktreeCreateActions
                                className={actionClassName}
                                machine={option.label}
                                onQuick={() => { onClose(); onCreate(option.value, 'quick'); }}
                                onCustom={() => { onClose(); onCreate(option.value, 'custom'); }}
                            />
                        ) : null}
                    </React.Fragment>
                ))}
            </SelectGroup>
        </>
    );
}

export function MachineTargetSection({ machines, worktrees, query, onCreate, onAuto, onClose, renderRow }: {
    machines: readonly MachineTargetOption[];
    worktrees: readonly MachineWorktreeOption[];
    query: string;
    onCreate?: CreateMachineWorktree;
    onAuto?: () => void;
    onClose: () => void;
    renderRow: (value: string, label: React.ReactNode, key?: string, icon?: 'computer' | 'git-branch') => React.ReactNode;
}) {
    const { t } = useI18n();
    if (machines.length === 0) return null;
    return (
        <MobileSheetSection title={t('chat.chatInput.machines.section')}>
            {onAuto && machines.some((option) => !option.unavailable) && matchesRankQuery([t('chat.chatInput.machines.auto')], query) ? (
                <MobileSheetRow icon="shuffle" onClick={() => { onClose(); onAuto(); }}>
                    {t('chat.chatInput.machines.auto')}
                </MobileSheetRow>
            ) : null}
            {machines.flatMap((option) => {
                const own = worktreesOf(worktrees, option.value);
                const named = matchesRankQuery([option.label], query);
                const shown = named ? own : rankByQuery(own, query, (worktree) => [worktree.label]);
                return named || shown.length > 0 ? [{ option, shown }] : [];
            }).map(({ option, shown }) => (
                <React.Fragment key={option.value}>
                    {renderRow(option.value, option.unavailable ? t('chat.chatInput.machines.unavailableShort', { machine: option.label }) : (
                        <>
                            <span dir="auto" className="block truncate">{option.label}</span>
                            {(option.missing || option.startsInWorktree) && <span className="block truncate font-normal typography-micro text-muted-foreground">{option.missing
                                ? t('machineWork.move.projectMissing')
                                : t('chat.chatInput.machines.startsInWorktree', { machine: option.label })}</span>}
                        </>
                    ), undefined, 'computer')}
                    {shown.map((worktree) => renderRow(worktree.value, worktree.label, undefined, 'git-branch'))}
                    {onCreate && !option.unavailable && !option.missing ? <>
                        <MobileSheetRow icon="flashlight" onClick={() => { onClose(); onCreate(option.value, 'quick'); }}>
                            {t('chat.chatInput.machines.worktreeQuickOn', { machine: option.label })}
                        </MobileSheetRow>
                        <MobileSheetRow icon="git-branch" onClick={() => { onClose(); onCreate(option.value, 'custom'); }}>
                            {t('chat.chatInput.machines.worktreeCustomOn', { machine: option.label })}
                        </MobileSheetRow>
                    </> : null}
                </React.Fragment>
            ))}
        </MobileSheetSection>
    );
}
