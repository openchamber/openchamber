
import * as React from 'react';

import { ComposerEditor, type ComposerEditorHandle } from '@/components/chat/composer/editor/ComposerEditor';
import type { ComposerLanguageContext } from '@/components/chat/composer/language/tokenize';
import { emojiInlinePicker } from '@/components/emoji/emojiInlinePicker';
import { useInlinePicker } from '@/components/inline-picker/useInlinePicker';
import { useOptionalThemeSystem } from '@/contexts/useThemeSystem';
import { useI18n } from '@/lib/i18n';
import { isIMECompositionEvent } from '@/lib/ime';
import { cn } from '@/lib/utils';
import { useUIStore } from '@/stores/useUIStore';

const NO_NAMES: ReadonlySet<string> = new Set();

const REFERENCE_EDITOR_MAX_LINES = 12;

const EMOJI_ONLY = [emojiInlinePicker];

const FIELD_CLASS = cn(
    'oc-surface-elevated oc-raised oc-field rounded-[var(--radius-xl)] bg-surface-elevated min-h-20 ps-3 pe-2.5 py-2.5',
    'hover:[&:not(:focus-within)]:[background-image:linear-gradient(var(--interactive-hover),var(--interactive-hover))]',
);

interface ReferenceMarkdownEditorProps {
    value: string;
    onChange: (value: string) => void;
    onSubmit: () => void;
    onCancel: () => void;
    placeholder: string;
    disabled?: boolean;
    autoFocus?: boolean;
    field?: boolean;
    'aria-label'?: string;
}

export const ReferenceMarkdownEditor: React.FC<ReferenceMarkdownEditorProps> = ({
    value, onChange, onSubmit, onCancel, placeholder, disabled = false, autoFocus = false, field = false, 'aria-label': ariaLabel,
}) => {
    const editorRef = React.useRef<ComposerEditorHandle>(null);
    const { direction } = useI18n();
    const isMobile = useUIStore((state) => state.isMobile);
    const emojiPicker = useInlinePicker({
        pickers: EMOJI_ONLY,
        getText: React.useCallback(() => editorRef.current?.getValue() ?? '', []),
        getCaret: React.useCallback(() => editorRef.current?.getSelection().start ?? 0, []),
        replaceRange: React.useCallback((from: number, to: number, insert: string) => {
            editorRef.current?.replaceRange(from, to, insert);
            editorRef.current?.focus();
        }, []),
        caretCoords: React.useCallback((position: number) => editorRef.current?.caretCoords(position) ?? null, []),
        rightToLeft: direction === 'rtl',
    });
    const themeVariant = useOptionalThemeSystem()?.currentTheme.metadata.variant === 'light' ? 'light' : 'dark';
    const languageContext = React.useMemo<ComposerLanguageContext>(() => ({
        inputMode: 'normal',
        knownAgentNames: NO_NAMES,
        confirmedMentions: NO_NAMES,
        knownSlashNames: NO_NAMES,
        knownSnippetTriggers: NO_NAMES,
        attachmentFilenames: [],
        fileIconVariant: themeVariant,
    }), [themeVariant]);

    React.useLayoutEffect(() => {
        if (!autoFocus) return;
        const editor = editorRef.current;
        if (!editor) return;
        editor.focus({ preventScroll: true });
        editor.setSelection(editor.getValue().length);
    }, [autoFocus]);

    const handleKeyDown = (event: KeyboardEvent): boolean => {
        if (isIMECompositionEvent(event)) return false;
        if (emojiPicker.handleKeyDown(event)) return true;
        if (event.key === 'Escape') {
            event.preventDefault();
            onCancel();
            return true;
        }
        if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            onSubmit();
            return true;
        }
        return false;
    };

    return (
        <div className="relative min-w-0">
            {emojiPicker.picker}
            <ComposerEditor
                ref={editorRef}
                dataChatInput="reference-body"
                value={value}
                languageContext={languageContext}
                onChange={(change) => {
                    onChange(change.value);
                    emojiPicker.sync(change.value, change.selection.start, !change.fromPaste && !change.fromValueProp);
                }}
                onSelectionChange={(selection) => emojiPicker.sync(editorRef.current?.getValue() ?? value, selection.start, false)}
                onKeyDown={handleKeyDown}
                editable={!disabled}
                placeholder={placeholder}
                spellCheck
                autoCorrect={isMobile ? 'on' : undefined}
                autoCapitalize={isMobile ? 'sentences' : 'none'}
                className={cn('typography-markdown', field && FIELD_CLASS, field && disabled && 'opacity-50')}
                maxLines={REFERENCE_EDITOR_MAX_LINES}
                aria-label={ariaLabel ?? placeholder}
            />
        </div>
    );
};
