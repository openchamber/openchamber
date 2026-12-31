import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useI18n } from '@/lib/i18n';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { useNodeMark } from '@/lib/locations/nodes-store';
import { cn, formatDirectoryName } from '@/lib/utils';
import { useFolderGoneMove } from './useFolderGoneMove';

export const FolderGoneMoveButton: React.FC<{ sessionId: string | null; directory: string; busy: boolean; className?: string }> = ({ sessionId, directory, busy, className }) => {
    const { t } = useI18n();
    const move = useFolderGoneMove(sessionId, directory);
    if (!move.run) return null;
    return (
        <>
            <Tooltip>
                <TooltipTrigger asChild>
                    <span className="inline-flex shrink-0">
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={move.moving || busy}
                            aria-busy={move.moving}
                            onClick={move.run}
                            onMouseDown={(event) => event.preventDefault()}
                            className={cn('typography-meta -my-1.5 shrink-0 text-[var(--primary-text)]', className)}
                        >
                            <ButtonFeedback state={move.moving ? 'pending' : null}>{move.label}</ButtonFeedback>
                        </Button>
                    </span>
                </TooltipTrigger>
                <TooltipContent side="top" sideOffset={6}>{t(busy ? 'sessions.sidebar.session.moveToWorktree.tooltipBusy' : 'contextTooltips.chat.moveSession')}</TooltipContent>
            </Tooltip>
            {move.dialog}
        </>
    );
};

export const SessionFolderMissingRow: React.FC<{ sessionId: string; directory: string; busy: boolean }> = React.memo(({ sessionId, directory, busy }) => {
    const { t } = useI18n();
    const nodeId = nodeIdOfLocation(directory);
    const machine = useNodeMark(nodeId)?.name || t('sessions.sidebar.group.machine');
    const name = formatDirectoryName(directory);
    return (
        <div role="group" className="flex oc-composer-row min-w-0 items-center gap-2 border-b border-edge ps-3 pe-1.5">
            <Icon name="alert" className="size-3.5 shrink-0 text-status-warning" aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate typography-meta text-muted-foreground" title={directory}>
                {nodeId ? t('chat.folderMissing.textOnMachine', { name, machine }) : t('chat.folderMissing.text', { name })}
            </span>
            <FolderGoneMoveButton sessionId={sessionId} directory={directory} busy={busy} />
        </div>
    );
});

SessionFolderMissingRow.displayName = 'SessionFolderMissingRow';
