import React from 'react';
import { clipboardImages } from '@/components/comments/useCommentImagePaste';
import { InlineDictationButton } from '@/components/dictation/InlineDictationButton';
import { useEmojiPicker } from '@/components/emoji/useEmojiPicker';
import { Icon } from '@/components/icon/Icon';
import { toast } from '@/components/ui';
import { ButtonTooltip } from '@/components/ui/action-toolbar';
import { buttonVariants } from '@/components/ui/button-variants';
import { useAnswerBoxFit } from '@/hooks/useAnswerBoxFit';
import { useBlobImageUrl } from '@/hooks/useBlobImageUrl';
import { useI18n } from '@/lib/i18n';
import { useFieldPanelOpen } from '@/lib/dictation/fieldDictation';
import { cn } from '@/lib/utils';
import { useUIStore } from '@/stores/useUIStore';
import { MAX_SAVED_ATTACHMENT_BYTES } from '@/sync/input-store';
import { AttachmentPickerInput } from './composer/input/ComposerAttachmentPickerInput';
import { appendInlineText } from './composer/text';
import { prepareFormFiles, withFormFiles } from './formAnswerFiles';
import type { FormAnswerFile } from './formCardState';
import { type FormDraftTarget, holdFormDraft, patchFormDraft } from './formDrafts';
import { FORM_CUSTOM_TEXTAREA_MIN_HEIGHT } from './formTextareaSizing';
import { answerDictationKey } from './useFormDictating';

interface FormAnswerBoxProps {
    fieldKey: string;
    draft?: FormDraftTarget | null;
    value: string;
    files?: readonly FormAnswerFile[];
    placeholder: string;
    disabled: boolean;
    autoFocus?: boolean;
    onValueChange: (value: string) => void;
    onKeyDown: (event: React.KeyboardEvent<HTMLTextAreaElement>) => void;
}

export function FormAnswerBox({
    fieldKey,
    draft,
    value,
    files = [],
    placeholder,
    disabled,
    autoFocus,
    onValueChange,
    onKeyDown,
}: FormAnswerBoxProps) {
    const { t } = useI18n();
    const isMobile = useUIStore((state) => state.isMobile);
    const boxRef = React.useRef<HTMLDivElement | null>(null);
    const textareaRef = React.useRef<HTMLTextAreaElement | null>(null);
    const pickerRef = React.useRef<HTMLInputElement | null>(null);
    const emojiPicker = useEmojiPicker(textareaRef);
    const [localValue, setLocalValue] = React.useState(value);

    React.useEffect(() => {
        setLocalValue(value);
    }, [value]);

    const dictationKey = draft ? answerDictationKey(draft, fieldKey) : null;
    useFieldPanelOpen(dictationKey, true);

    useAnswerBoxFit(boxRef, textareaRef, localValue, files.length);

    const addFiles = async (picked: File[]) => {
        if (!draft || picked.length === 0) return;
        holdFormDraft(draft);
        const prepared = await prepareFormFiles(picked);
        if (prepared.files.length > 0) patchFormDraft(draft, fieldKey, (current) => ({ files: withFormFiles(current.files ?? [], prepared.files) }));
        for (const name of prepared.unreadable) toast.error(t('chat.chatInput.toast.attachNamedFailed', { name }));
        for (const name of prepared.tooLarge) {
            toast.error(t('chat.fileAttachment.toast.overSendLimit', { name, size: `${MAX_SAVED_ATTACHMENT_BYTES / 1024 / 1024} MB` }));
        }
    };

    const buttonClassName = cn(buttonVariants({ variant: 'ghost', size: 'icon' }), 'rounded-full', isMobile && 'size-10');

    return (
        <div ref={boxRef} className={cn(
            'oc-surface-elevated oc-raised oc-field w-full rounded-md bg-[var(--surface-elevated)]',
            disabled ? 'opacity-60' : null,
        )}>
            <div>
                <textarea
                    ref={textareaRef}
                    value={localValue}
                    placeholder={placeholder}
                    disabled={disabled}
                    autoFocus={autoFocus}
                    style={{ height: FORM_CUSTOM_TEXTAREA_MIN_HEIGHT }}
                    onChange={(event) => {
                        setLocalValue(event.target.value);
                        onValueChange(event.target.value);
                    }}
                    onPaste={(event) => {
                        const images = draft ? clipboardImages(event.clipboardData) : [];
                        if (images.length === 0) return;
                        event.preventDefault();
                        void addFiles(images);
                    }}
                    onKeyDown={onKeyDown}
                    className="block w-full resize-none bg-transparent px-2 py-1 typography-meta text-foreground outline-none placeholder:text-muted-foreground caret-[var(--primary-base)]"
                />
                {emojiPicker}
            </div>
            {draft && dictationKey ? (
                <div className="flex flex-wrap items-end gap-1 px-1 pb-1">
                    {files.map((file) => (
                        <AnswerFile
                            key={file.id}
                            file={file}
                            disabled={disabled}
                            onRemove={() => patchFormDraft(draft, fieldKey, (current) => ({ files: current.files?.filter(({ id }) => id !== file.id) }))}
                        />
                    ))}
                    <div className="ms-auto flex min-w-0 items-center" onMouseDown={(event) => event.preventDefault()}>
                        <AttachmentPickerInput
                            ref={pickerRef}
                            onChange={(event) => {
                                void addFiles(Array.from(event.target.files ?? []));
                                event.target.value = '';
                            }}
                        />
                        <ButtonTooltip label={t('chat.chatInput.actions.attachFiles')} className="shrink-0">
                            <button
                                type="button"
                                disabled={disabled}
                                className={buttonClassName}
                                aria-label={t('chat.chatInput.actions.attachFiles')}
                                onClick={() => pickerRef.current?.click()}
                            >
                                <Icon name="attachment-2" className="size-4" />
                            </button>
                        </ButtonTooltip>
                        <InlineDictationButton
                            fieldKey={dictationKey}
                            panelKey={dictationKey}
                            onStart={() => holdFormDraft(draft)}
                            onTranscript={(spoken) => patchFormDraft(draft, fieldKey, (current) => ({ text: appendInlineText(current.text, spoken) }))}
                            disabled={disabled}
                            buttonClassName={buttonClassName}
                        />
                    </div>
                </div>
            ) : null}
        </div>
    );
}

function AnswerFile({ file: { file, name }, disabled, onRemove }: { file: FormAnswerFile; disabled: boolean; onRemove: () => void }) {
    const { t } = useI18n();
    const isMobile = useUIStore((state) => state.isMobile);
    const isImage = file.type.startsWith('image/');
    const preview = useBlobImageUrl(isImage ? file : undefined);

    return (
        <div className="relative max-w-full" title={name}>
            {isImage
                ? <img src={preview} alt={name} className={cn('rounded-md border border-edge-muted object-cover', isMobile ? 'size-20' : 'size-14')} />
                : <span className="flex h-8 max-w-48 items-center gap-1 rounded-md border border-edge-muted ps-2 pe-7 typography-micro text-foreground"><span className="truncate">{name}</span></span>}
            <button
                type="button"
                onClick={onRemove}
                disabled={disabled}
                aria-label={t('chat.chatInput.contextPreview.remove')}
                className="absolute end-0.5 top-0.5 flex size-5 items-center justify-center rounded-full bg-[var(--surface-elevated)] text-foreground"
            >
                <Icon name="close" className="size-3.5" />
            </button>
        </div>
    );
}
