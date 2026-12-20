import React from 'react';

import { CommentTextEditor } from '@/components/comments/CommentTextEditor';
import { useCommentImagePaste } from '@/components/comments/useCommentImagePaste';
import { InlineDictationButton } from '@/components/dictation/InlineDictationButton';
import { Icon } from '@/components/icon/Icon';
import { buttonVariants } from '@/components/ui/button-variants';
import { HoverTooltip } from '@/components/ui/row-tooltip';
import { useFieldRecording } from '@/lib/dictation/fieldDictation';
import { useI18n } from '@/lib/i18n';
import { useFieldHeightMorph } from '@/lib/motion/useSizeMorph';
import { cn } from '@/lib/utils';
import { useSelectionCommentEditor } from '@/hooks/useSelectionCommentDictation';
import { commentSendRow, useStackedCommentField } from '@/hooks/useStackedCommentField';
import { deliverSelectionCommentText } from './selectionCommentDictation';

interface SelectionCommentInputProps {
    value: string;
    onChange: (value: string) => void;
    fieldKey: string;
    onSubmit: () => void;
    onCancel: () => void;
    imagePaste: ReturnType<typeof useCommentImagePaste>;
    opening: boolean;
}

export const SelectionCommentInput = ({ value, onChange, fieldKey, onSubmit, onCancel, imagePaste, opening }: SelectionCommentInputProps) => {
    const { t } = useI18n();
    const hasText = Boolean(value.trim());
    const dictating = Boolean(useFieldRecording(fieldKey));
    const editorRef = React.useRef<HTMLDivElement>(null);
    const stacked = useStackedCommentField(editorRef, Boolean(value));
    const boxRef = React.useRef<HTMLDivElement>(null);
    useFieldHeightMorph(boxRef);
    useSelectionCommentEditor(fieldKey, value, onChange);

    const attach = () => {
        if (!dictating) onSubmit();
    };

    return (
        <div
            className={cn(
                'relative w-80 max-w-[calc(100vw-1rem)]',
                'transition-[opacity,transform] duration-200 ease-out',
                opening ? 'opacity-0 translate-y-[4px]' : 'opacity-100 translate-y-0'
            )}
        >
            <HoverTooltip label={t('inlineComment.actions.cancel')}>
                <button
                    type="button"
                    onClick={(event) => {
                        event.stopPropagation();
                        onCancel();
                    }}
                    onPointerDown={(event) => event.stopPropagation()}
                    onTouchStart={(event) => event.stopPropagation()}
                    disabled={!hasText}
                    tabIndex={hasText ? 0 : -1}
                    aria-hidden={!hasText}
                    className={cn(
                        'oc-glass-popover oc-glass-floating absolute -start-1 -top-1 z-10 flex size-5 items-center justify-center rounded-full text-muted-foreground transition-[opacity,transform,color] duration-150 hover:text-foreground',
                        hasText ? 'scale-100 opacity-100' : 'pointer-events-none scale-75 opacity-0',
                    )}
                    aria-label={t('inlineComment.actions.cancel')}
                >
                    <Icon name="close" className="size-3" />
                </button>
            </HoverTooltip>
            <div
                ref={boxRef}
                className="oc-glass-popover oc-glass-floating grid grid-cols-[minmax(0,1fr)_auto_auto] items-end gap-x-2 rounded-3xl py-1 ps-4 pe-1"
            >
                <CommentTextEditor
                    ref={editorRef}
                    value={value}
                    onChange={onChange}
                    onSubmit={attach}
                    onCancel={onCancel}
                    enterSubmits
                    imagePaste={imagePaste}
                    placeholder={t('chat.textSelection.comment.placeholder')}
                    className={cn(
                        'col-start-1 py-1.5 text-sm leading-5 text-foreground',
                        dictating ? 'row-start-2' : 'row-start-1',
                        stacked ? 'col-span-full pe-3' : dictating && 'col-span-2',
                    )}
                />
                <div
                    className={cn(
                        'mb-0.5 flex min-w-0 items-center gap-1 empty:hidden',
                        dictating
                            ? 'col-span-full row-start-1 min-h-8 [&>[role=status]]:me-auto'
                            : cn('col-start-2', stacked ? 'row-start-2' : 'row-start-1'),
                    )}
                    onMouseDown={(event) => event.preventDefault()}
                >
                    <InlineDictationButton
                        fieldKey={fieldKey}
                        panelKey={fieldKey}
                        showFailureToast={false}
                        onTranscript={(text) => deliverSelectionCommentText(fieldKey, text)}
                        buttonClassName={cn(buttonVariants({ variant: 'ghost', size: 'icon' }), 'rounded-full focus-visible:bg-interactive-hover')}
                    />
                </div>
                <HoverTooltip label={t('chat.textSelection.comment.attach')}>
                    <button
                        type="button"
                        onClick={attach}
                        disabled={dictating}
                        className={cn(
                            'mb-0.5 flex shrink-0 items-center justify-center rounded-full bg-[var(--primary-base)] text-[var(--primary-foreground)] hover:opacity-90 disabled:opacity-50 transition-opacity duration-150',
                            'col-start-3 h-8 w-8',
                            commentSendRow(dictating, stacked),
                        )}
                        aria-label={t('chat.textSelection.comment.attach')}
                    >
                        <Icon name="attachment-2" className="h-4 w-4" />
                    </button>
                </HoverTooltip>
            </div>
        </div>
    );
};
