import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { useI18n } from '@/lib/i18n';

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
        onKeyDown: (event: React.KeyboardEvent) => { if (event.key === 'Enter') event.stopPropagation(); },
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
                    <Icon name="worktree" className="size-4 shrink-0 text-muted-foreground" />
                    {t('chat.chatInput.worktreeCustom')}
                </button>
            ) : null}
        </>
    );
}
