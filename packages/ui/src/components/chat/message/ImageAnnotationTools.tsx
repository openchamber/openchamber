import React from 'react';
import { Popover } from '@base-ui/react/popover';
import { FloatingCommentPill } from '@/components/comments/FloatingCommentPill';
import { COMMENT_FIELD_CLASS } from '@/components/comments/commentFieldClass';
import { useCommentEnterSubmit } from '@/components/comments/useCommentEnterSubmit';
import { Icon } from '@/components/icon/Icon';
import type { IconName } from '@/components/icon/icons';
import { PRESSED_CLASS, ToolbarButton, ToolbarTooltipButton } from '@/components/ui/action-toolbar';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogTitle } from '@/components/ui/dialog';
import { dropdownMenuPopupClass } from '@/components/ui/dropdown-menu.styles';
import { GlassRedrawGuard } from '@/components/ui/glass-redraw-guard';
import { MOBILE_HEADER_BUTTON_CLASS } from '@/components/ui/mobileHeader';
import { Spinner } from '@/components/ui/spinner';
import { useFittedCommentField } from '@/hooks/useFittedCommentField';
import { useDeviceInfo } from '@/lib/device';
import { useI18n } from '@/lib/i18n';
import { isIMECompositionEvent } from '@/lib/ime';
import { formatShortcutForDisplay } from '@/lib/shortcuts/bindings';
import { cn } from '@/lib/utils';
import { tools, shortcuts, type Tool } from './imageAnnotation';
import { inks, weights } from './imageAnnotationPalette';
import type { Annotation } from './useImageAnnotation';
import type { Rect, Size } from './imageViewerMath';

const icons = {
    select: 'cursor', pen: 'edit-2', text: 'text', rectangle: 'checkbox-blank', ellipse: 'checkbox-blank-circle', arrow: 'arrow-right-up',
} satisfies Record<Tool, IconName>;
const redoIcon: IconName = 'arrow-go-forward';
const weightLabels = ['chat.imageViewer.annotation.thin', 'chat.imageViewer.annotation.medium', 'chat.imageViewer.annotation.thick'] as const;
const FIELD_WIDTH = 320;
const FIELD_ROOM = 190;
const FIELD_GAP = 10;
const EDGE = 8;

type Props = { editor: Annotation; fit: number };

export function AnnotationToggle({ editor, phone }: { editor: Annotation; phone?: boolean }) {
    const { t } = useI18n();
    const label = t('chat.imageViewer.annotation.toggle');
    if (!phone) {
        return <ToolbarTooltipButton data-image-annotator-toggle="" label={label} icon="markup" pressed={editor.active} disabled={editor.busy} onClick={editor.toggle} />;
    }
    return <button type="button" data-image-annotator-toggle="" aria-label={label} aria-pressed={editor.active} disabled={editor.busy} onClick={editor.toggle}
        className={cn(MOBILE_HEADER_BUTTON_CLASS, editor.active && PRESSED_CLASS)}>
        <Icon name="markup" className="size-5" />
    </button>;
}

function AddButton({ editor }: { editor: Annotation }) {
    const { t } = useI18n();
    return <Button size="sm" disabled={editor.busy || (!editor.dirty && !editor.draftText.trim())} onClick={editor.attach}>
        {editor.busy ? <Spinner className="size-4" /> : <Icon name="attachment-2" className="size-4" />}
        {t('chat.imageViewer.annotation.add')}
    </Button>;
}

function StylePicker({ editor, fit, phone }: Props & { phone?: boolean }) {
    const { t } = useI18n();
    const { selected, weight, ink } = editor;
    const color = selected?.color ?? ink;
    const width = selected ? selected.width * fit : weight;
    const activeWeight = weights.reduce((best, value) => Math.abs(value - width) < Math.abs(best - width) ? value : best);
    const label = t('chat.imageViewer.annotation.style');
    const size = phone ? 'size-10' : 'size-7';
    const option = (active: boolean) => cn('px-0', size, active && PRESSED_CLASS);
    return <Popover.Root open={editor.palette} onOpenChange={editor.setPalette}>
        <Popover.Trigger disabled={editor.busy} render={<Button variant="ghost" size="xs" aria-label={label} title={label} className={cn('px-0', size)} />}>
            <span className={cn('rounded-full ring-1 ring-inset ring-foreground/20', phone ? 'size-5' : 'size-4')} style={{ backgroundColor: color }} />
        </Popover.Trigger>
        <Popover.Portal>
            <Popover.Positioner side="top" sideOffset={phone ? 14 : 10} collisionPadding={EDGE} className="z-[120]">
                <Popover.Popup data-image-annotator-ui="" aria-label={label} className={cn(dropdownMenuPopupClass, 'flex flex-col gap-1')}>
                    <GlassRedrawGuard />
                    <div className="flex">
                        {inks.map(({ value, label: name }) => <Button key={value} variant="ghost" size="xs" aria-label={t(name)} aria-pressed={color === value}
                            className={option(color === value)} onClick={() => editor.style(value, width, fit)}>
                            <span className="size-4 rounded-full ring-1 ring-inset ring-foreground/20" style={{ backgroundColor: value }} />
                        </Button>)}
                    </div>
                    <div className="flex">
                        {weights.map((value, index) => <Button key={value} variant="ghost" size="xs" aria-pressed={activeWeight === value} aria-label={t(weightLabels[index])}
                            className={cn(option(activeWeight === value), 'w-auto flex-1')} onClick={() => editor.style(color, value, fit)}>
                            <span className="w-5 rounded-full bg-current" style={{ height: value }} />
                        </Button>)}
                    </div>
                </Popover.Popup>
            </Popover.Positioner>
        </Popover.Portal>
    </Popover.Root>;
}

function ToolAction({ phone, label, icon, shortcut, ...props }: Omit<React.ComponentProps<typeof ToolbarTooltipButton>, 'shortcut'> & { phone?: boolean; shortcut: string }) {
    return phone
        ? <ToolbarButton label={label} icon={icon} {...props} className="size-10" iconClassName="size-5" />
        : <ToolbarTooltipButton label={label} icon={icon} shortcut={formatShortcutForDisplay(shortcut)} {...props} className="size-7" iconClassName="size-4" />;
}

function DrawingTools({ editor, fit, phone }: Props & { phone?: boolean }) {
    const { t } = useI18n();
    return <div className="flex items-center gap-0.5">
        {tools.map(tool => <ToolAction key={tool} phone={phone} label={t(`chat.imageViewer.annotation.${tool}`)} icon={icons[tool]}
            shortcut={shortcuts[tool]} pressed={editor.tool === tool} disabled={editor.busy} onClick={() => editor.choose(tool)} />)}
        <StylePicker editor={editor} fit={fit} phone={phone} />
    </div>;
}

function HistoryTools({ editor, phone }: { editor: Annotation; phone?: boolean }) {
    const { t } = useI18n();
    return <div className="flex items-center gap-0.5">
        <ToolAction phone={phone} label={t('chat.imageViewer.annotation.undo')} icon="arrow-go-back" shortcut="mod+z" disabled={editor.busy || !editor.canUndo} onClick={() => editor.travel('undo')} />
        <ToolAction phone={phone} label={t('chat.imageViewer.annotation.redo')} icon={redoIcon} shortcut="mod+shift+z" disabled={editor.busy || !editor.canRedo} onClick={() => editor.travel('redo')} />
        <ToolAction phone={phone} label={t('chat.imageViewer.annotation.delete')} icon="delete-bin" shortcut="delete" disabled={editor.busy || !editor.selected} onClick={editor.remove} />
    </div>;
}

const keepPictureFocus = (editor: Annotation) => (event: React.MouseEvent) => {
    if (!editor.editing) event.preventDefault();
};

export function AnnotationBar({ editor, fit }: Props) {
    return <div className="pointer-events-none absolute inset-x-0 bottom-3 z-20 flex justify-center">
        <div data-image-annotator-ui="" onMouseDown={keepPictureFocus(editor)} className="oc-glass-popover oc-glass-floating pointer-events-auto flex items-center gap-3 rounded-xl p-1">
            <DrawingTools editor={editor} fit={fit} />
            <HistoryTools editor={editor} />
            <AddButton editor={editor} />
        </div>
    </div>;
}

export function AnnotationDock({ editor, fit }: Props) {
    return <div className="relative mx-auto mb-2 w-fit max-w-[calc(100%-1rem)]">
        <div data-image-annotator-ui="" inert={editor.editing !== null} onMouseDown={keepPictureFocus(editor)}
            className={cn('oc-glass-popover oc-glass-floating flex flex-col gap-1 rounded-2xl p-1.5', editor.editing && 'invisible')}>
            <DrawingTools editor={editor} fit={fit} phone />
            <div className="flex items-center justify-between gap-2">
                <HistoryTools editor={editor} phone />
                <AddButton editor={editor} />
            </div>
        </div>
        {editor.editing ? <div className="absolute inset-x-0 bottom-0"><TextField editor={editor} /></div> : null}
    </div>;
}

function TextField({ editor }: { editor: Annotation }) {
    const { t } = useI18n();
    const { isMobile } = useDeviceInfo();
    const { input, draftText } = editor;
    const keys = useCommentEnterSubmit();
    useFittedCommentField(input, draftText);
    const keepFieldFocus = (event: React.MouseEvent) => {
        if (!(event.target instanceof HTMLTextAreaElement)) event.preventDefault();
    };
    return <div data-image-annotator-ui="" onMouseDown={keepFieldFocus} className="[--oc-glass-popover-opacity:94%]">
        <FloatingCommentPill hasText={Boolean(draftText.trim())} onCancel={editor.cancelText} onSubmit={editor.commitText}
            submitLabel={t('chat.imageViewer.annotation.place')} submitIcon="check">
            <textarea ref={input} autoFocus rows={1} value={draftText} onChange={event => editor.setDraftText(event.currentTarget.value)}
                aria-label={t('chat.imageViewer.annotation.text')} placeholder={t('chat.imageViewer.annotation.textPlaceholder')}
                enterKeyHint={keys.returnKeySends ? 'done' : undefined}
                className={cn(COMMENT_FIELD_CLASS, 'flex-1 py-1.5', isMobile && 'text-base leading-6')}
                onBlur={event => { if (document.activeElement !== event.currentTarget) editor.commitText(); }}
                onKeyDown={event => {
                    event.stopPropagation();
                    if (isIMECompositionEvent(event) || event.key !== 'Enter' || !keys.shouldSubmit(event)) return;
                    event.preventDefault();
                    editor.commitText();
                }} />
        </FloatingCommentPill>
    </div>;
}

export function AnnotationTextField({ editor, anchor, area }: { editor: Annotation; anchor: Rect; area: Size }) {
    const width = Math.min(FIELD_WIDTH, area.width - EDGE * 2);
    const left = Math.max(EDGE, Math.min(anchor.left + anchor.width / 2 - width / 2, area.width - width - EDGE));
    const below = anchor.top + anchor.height + FIELD_GAP;
    const place = below + FIELD_ROOM <= area.height
        ? { top: Math.max(EDGE, below) }
        : { bottom: Math.max(EDGE, Math.min(area.height - anchor.top + FIELD_GAP, area.height - FIELD_ROOM)) };
    return <div className="absolute z-30" style={{ left, width, ...place }}>
        <TextField editor={editor} />
    </div>;
}

const focusPicture = () => {
    document.querySelector('[data-image-viewer]')?.closest<HTMLElement>('[role="dialog"][data-open]')?.focus();
    return false;
};

export function AnnotationConfirmation({ editor }: { editor: Annotation }) {
    const { t } = useI18n();
    return <Dialog open={!!editor.pending} onOpenChange={open => { if (!open && !editor.busy) editor.keep(); }}>
        <DialogContent className="max-w-md" layerClassName="z-[80]" backdropProps={{ className: 'z-[80]' }} showCloseButton={false}
            finalFocus={focusPicture}>
            <DialogTitle>{t('chat.imageViewer.annotation.confirm')}</DialogTitle>
            <DialogFooter>
                <Button size="sm" variant="outline" disabled={editor.busy} onClick={editor.keep}>{t('chat.imageViewer.annotation.keep')}</Button>
                <Button size="sm" variant="destructive" disabled={editor.busy} onClick={() => editor.pending?.()}>{t('chat.imageViewer.annotation.discard')}</Button>
                <AddButton editor={editor} />
            </DialogFooter>
        </DialogContent>
    </Dialog>;
}
