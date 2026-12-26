import React from 'react';
import type { TurnChangedFile } from '../../lib/turns/types';
import { cn } from '@/lib/utils';
import { useChatSessionSelection, useChatTranscriptDirectory } from '../../chatColumnSession';
import { useOpenTurnDiff } from '../useOpenTurnDiff';
import { Icon } from '@/components/icon/Icon';
import { HoverTooltip } from '@/components/ui/row-tooltip';
import { useI18n } from '@/lib/i18n';
import { FileTypeIcon } from '@/components/icons/FileTypeIcon';
import { useEffectiveDirectory } from '@/hooks/useEffectiveDirectory';
import { hasTextSelectionInside } from '@/lib/textSelection';
import { DiffCount } from '@/components/ui/diff-count';
import { useKeepFocusedElementInView } from '@/hooks/useKeepFocusedElementInView';
import {
    getDisplayFileName, CHANGED_FILE_CHIP_BUTTON_CLASS_NAME, CHANGED_FILE_CHIP_CLASS_NAME,
    CHANGED_FILE_CHIP_HOVER_CLASS_NAME, CHANGED_FILE_CHIP_LIMIT, CHANGED_FILE_CHIP_STYLE,
} from './changedFileChip';

const TurnChangedFileChipContent = React.memo(({ file, interactive = false }: { file: TurnChangedFile; interactive?: boolean }) => (
    <span
        className={cn(CHANGED_FILE_CHIP_CLASS_NAME, interactive && CHANGED_FILE_CHIP_HOVER_CLASS_NAME)}
        style={CHANGED_FILE_CHIP_STYLE}
    >
        <FileTypeIcon filePath={file.file} className="h-3.5 w-3.5 flex-shrink-0" />
        <span className="max-w-52 truncate text-foreground/80" title={file.file}>{getDisplayFileName(file.file)}</span>
        {file.additions !== undefined && file.deletions !== undefined ? (
            <DiffCount added={file.additions} removed={file.deletions} className="typography-meta" />
        ) : null}
    </span>
));

const TurnChangedFilePillButton = React.memo(({
    file,
    onOpen,
}: {
    file: TurnChangedFile;
    onOpen: (file: string) => void;
}) => {
    const { t } = useI18n();
    return (
        <button
            type="button"
            className={CHANGED_FILE_CHIP_BUTTON_CLASS_NAME}
            aria-label={t('chat.changedFiles.actions.openFileTitle', { path: file.file })}
            title={file.file}
            onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                if (hasTextSelectionInside(event.currentTarget)) return;
                onOpen(file.file);
            }}
        >
            <TurnChangedFileChipContent file={file} interactive />
        </button>
    );
});

const StaticTurnChangedFilePills = React.memo(({ files }: { files: TurnChangedFile[] }) => (
    <>
        {files.map((file) => (
            <span key={file.file} className="inline-flex h-8 max-w-full items-center" title={file.file}>
                <TurnChangedFileChipContent file={file} />
            </span>
        ))}
    </>
));

const InteractiveTurnChangedFilePills = React.memo(({ files, turnId, sessionId: explicitSessionId }: { files: TurnChangedFile[]; turnId?: string; sessionId?: string }) => {
    const effectiveDirectory = useEffectiveDirectory();
    const transcriptDirectory = useChatTranscriptDirectory();
    const directory = transcriptDirectory ?? effectiveDirectory ?? null;
    const panelDirectory = effectiveDirectory ?? transcriptDirectory ?? null;
    const { sessionId: columnSessionId } = useChatSessionSelection();
    const sessionId = explicitSessionId ?? columnSessionId;
    const openFileTurnDiff = useOpenTurnDiff();

    const openTurnDiff = React.useCallback((file: string) => {
        openFileTurnDiff({ directory, panelDirectory, file, sessionId, turnId });
    }, [directory, openFileTurnDiff, panelDirectory, sessionId, turnId]);

    return (
        <>
            {files.map((file) => file.inTurnDiff === false ? (
                <span key={file.file} className="inline-flex h-8 max-w-full items-center" title={file.file}>
                    <TurnChangedFileChipContent file={file} />
                </span>
            ) : (
                <TurnChangedFilePillButton key={file.file} file={file} onOpen={openTurnDiff} />
            ))}
        </>
    );
});

function ChangedFileOverflow({ expanded, hiddenCount, onToggle }: { expanded: boolean; hiddenCount: number; onToggle: () => void }) {
    const { t } = useI18n();
    const toggleRef = React.useRef<HTMLButtonElement>(null);
    useKeepFocusedElementInView(toggleRef, !expanded);
    const label = expanded
        ? t('chat.changedFiles.actions.showFewer')
        : t('chat.changedFiles.actions.otherFiles', { count: hiddenCount });
    return (
            <HoverTooltip label={label}>
                <button
                    ref={toggleRef}
                    type="button"
                    className={CHANGED_FILE_CHIP_BUTTON_CLASS_NAME}
                    aria-expanded={expanded}
                    aria-label={label}
                    onClick={(event) => {
                        event.stopPropagation();
                        onToggle();
                    }}
                >
                    <span className={cn(CHANGED_FILE_CHIP_CLASS_NAME, CHANGED_FILE_CHIP_HOVER_CLASS_NAME)} style={CHANGED_FILE_CHIP_STYLE}>
                        {expanded ? (
                            <span className="inline-flex h-[round(1.35em,1px)] items-center">
                                <Icon name="arrow-up-s" className="h-3.5 w-3.5" />
                            </span>
                        ) : `+${hiddenCount}`}
                    </span>
                </button>
            </HoverTooltip>
    );
}

export const TurnChangedFilePills = React.memo(({ files, turnId, isLatestTurn, sessionId }: { files?: TurnChangedFile[]; turnId?: string; isLatestTurn: boolean; sessionId?: string }) => {
    const [expanded, setExpanded] = React.useState(false);
    if (!files || files.length === 0) return null;

    const hiddenCount = files.length - CHANGED_FILE_CHIP_LIMIT;
    const visibleFiles = expanded || hiddenCount <= 0 ? files : files.slice(0, CHANGED_FILE_CHIP_LIMIT);
    return <>
        {isLatestTurn || turnId
            ? <InteractiveTurnChangedFilePills files={visibleFiles} turnId={isLatestTurn ? undefined : turnId} sessionId={sessionId} />
            : <StaticTurnChangedFilePills files={visibleFiles} />}
        {hiddenCount > 0 && <ChangedFileOverflow expanded={expanded} hiddenCount={hiddenCount} onToggle={() => setExpanded((value) => !value)} />}
    </>;
});
