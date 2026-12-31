import React from 'react';

import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

export type LargeTextPasteChoiceAction = 'attach' | 'inline';

export type LargeTextPasteChoiceKind = 'text' | 'documents';

const LABEL_KEYS = {
    text: {
        title: 'chat.chatInput.largeTextPaste.title',
        attach: 'chat.chatInput.largeTextPaste.attach',
        inline: 'chat.chatInput.largeTextPaste.inline',
    },
    documents: {
        title: 'chat.chatInput.documentAttach.title',
        attach: 'chat.chatInput.documentAttach.save',
        inline: 'chat.chatInput.documentAttach.convert',
    },
} as const;

type LargeTextPasteChoiceProps = {
    kind: LargeTextPasteChoiceKind;
    takeFocus: boolean;
    expanded?: boolean;
    onChoose: (action: LargeTextPasteChoiceAction, explicitlyChosen: boolean) => void;
    onTypeThrough: (text: string) => void;
};

const buttonClassName = cn(
    'oc-control-focus min-h-7 px-2.5 py-1 rounded-md outline-none pointer-coarse:min-h-9 pointer-coarse:px-3.5',
    'typography-ui-label font-medium text-[var(--oc-text-intermediate)]',
    'hover:bg-interactive-hover hover:text-foreground',
    'focus:bg-interactive-hover focus:text-foreground',
    'transition-colors duration-150',
);

export const LargeTextPasteChoice: React.FC<LargeTextPasteChoiceProps> = ({ kind, takeFocus, expanded = false, onChoose, onTypeThrough }) => {
    const { t } = useI18n();
    const labels = LABEL_KEYS[kind];
    const attachRef = React.useRef<HTMLButtonElement>(null);
    const inlineRef = React.useRef<HTMLButtonElement>(null);

    React.useEffect(() => {
        if (takeFocus) attachRef.current?.focus({ preventScroll: true });
    }, [takeFocus]);

    const focusedAction = (): LargeTextPasteChoiceAction => (
        document.activeElement === inlineRef.current ? 'inline' : 'attach'
    );

    const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
        if (event.nativeEvent.isComposing) return;
        const { key } = event;
        if (key === 'ArrowLeft' || key === 'ArrowRight' || key === 'Tab') {
            (focusedAction() === 'attach' ? inlineRef : attachRef).current?.focus();
        } else if (key === 'Enter') {
            onChoose(focusedAction(), true);
        } else if (key === 'Escape') {
            onChoose('inline', true);
        } else if (key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
            onTypeThrough(key);
        } else {
            return;
        }
        event.preventDefault();
        event.stopPropagation();
    };

    const handleBlur = (event: React.FocusEvent<HTMLDivElement>) => {
        if (!takeFocus) return;
        if (event.currentTarget.contains(event.relatedTarget)) return;
        if (!document.hasFocus()) return;
        onChoose('inline', false);
    };

    return (
        <div
            role="group"
            aria-label={t(labels.title)}
            data-composer-choice="true"
            onKeyDown={handleKeyDown}
            onBlur={handleBlur}
            onMouseDown={(event) => event.preventDefault()}
            className={cn(
                'absolute inset-s-3 z-50',
                expanded ? 'top-2' : 'bottom-full mb-2',
                'flex items-center whitespace-nowrap',
                'oc-glass-popover oc-glass-floating rounded-xl',
                'p-1',
            )}
        >
            <button ref={attachRef} type="button" className={buttonClassName} onClick={() => onChoose('attach', true)}>
                {t(labels.attach)}
            </button>
            <div className="mx-0.5 h-5 w-px shrink-0 bg-[var(--interactive-border)]" />
            <button ref={inlineRef} type="button" className={buttonClassName} onClick={() => onChoose('inline', true)}>
                {t(labels.inline)}
            </button>
        </div>
    );
};
