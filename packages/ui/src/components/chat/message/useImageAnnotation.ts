import React from 'react';
import { flushSync } from 'react-dom';
import { toast } from '@/components/ui';
import { useGalleryJob } from '@/hooks/useGalleryJob';
import { useWindowBlur } from '@/hooks/useWindowBlur';
import { useI18n } from '@/lib/i18n';
import { emptyHistory, history, placeText, shortcuts, tools, type Mark, type Tool } from './imageAnnotation';
import { useAnnotationDelivery } from './imageAnnotationDelivery';
import { exportAnnotation } from './imageAnnotationExport';
import { inks, weights } from './imageAnnotationPalette';
import type { GalleryItem } from './imagePreviewSource';
import type { Size } from './imageViewerMath';

const CONTROL_SELECTOR = 'button, a, input, textarea, [role="button"]';

const textMeasure = (font: number) => {
    const context = document.createElement('canvas').getContext('2d');
    if (context) context.font = `600 ${font}px sans-serif`;
    return (line: string) => context?.measureText(line).width ?? line.length * font * 0.6;
};

export type Annotation = ReturnType<typeof useImageAnnotation>;

export function useImageAnnotation(filename: string, closeViewer: () => void, index: number, open: boolean, items: readonly GalleryItem[]) {
    const { t } = useI18n();
    const delivery = useAnnotationDelivery();
    const [active, setActive] = React.useState(false);
    const [tool, setTool] = React.useState<Tool>('pen');
    const [ink, setInk] = React.useState<string>(inks[0].value);
    const [weight, setWeight] = React.useState<number>(weights[1]);
    const [palette, setPalette] = React.useState(false);
    const [state, dispatch] = React.useReducer(history, emptyHistory);
    const [id, select] = React.useState<number | null>(null);
    const input = React.useRef<HTMLTextAreaElement>(null);
    const [field, setField] = React.useState<{ mark: Mark; size: Size } | null>(null);
    const [draftText, setDraftText] = React.useState('');
    const editing = React.useMemo(
        () => field && placeText(field.mark, draftText, field.size, textMeasure(field.mark.font ?? 1)),
        [draftText, field],
    );
    const edit = (mark: Mark, size: Size) => {
        setField({ mark, size });
        setDraftText(mark.text ?? '');
    };
    const cancelText = () => {
        input.current = null;
        setField(null);
        setDraftText('');
    };
    const [pending, setPending] = React.useState<(() => void) | null>(null);
    const [busy, setBusy] = React.useState(false);
    const focusComposer = React.useRef(false);
    const finalFocus = (returnFocus?: HTMLElement) => {
        if (!focusComposer.current) return returnFocus ?? true;
        focusComposer.current = false;
        delivery.focusInput();
        return false;
    };
    const job = useGalleryJob(open, index, items);
    const layer = React.useRef<SVGGElement>(null);
    const cancelStroke = React.useRef<(() => void) | null>(null);
    const space = React.useRef(false);
    const sequence = React.useRef(0);
    const { marks } = state;
    const selected = marks.find(mark => mark.id === id);
    const dirty = marks.length > 0;

    const [session, setSession] = React.useState({ index, open, items });
    if (session.index !== index || session.open !== open || session.items !== items) {
        setSession({ index, open, items });
        dispatch('reset');
        select(null);
        setField(null);
        setPalette(false);
        setPending(null);
        setActive(false);
        setBusy(false);
    }

    useWindowBlur(active, () => {
        space.current = false;
        cancelStroke.current?.();
    });

    const choose = (next: Tool) => {
        cancelStroke.current?.();
        select(null);
        setTool(next);
    };
    const toggle = () => {
        commitText();
        choose(tool);
        setPalette(false);
        setActive(!active);
    };
    const save = (mark: Mark) => {
        dispatch(marks.some(m => m.id === mark.id) ? marks.map(m => m.id === mark.id ? mark : m) : [...marks, mark]);
    };
    const commitText = () => {
        if (!editing || !input.current) return false;
        cancelText();
        if (!draftText.trim() || draftText === field?.mark.text) return false;
        save(editing);
        return true;
    };
    const style = (color: string, width: number, fit: number) => {
        setInk(color);
        setWeight(width);
        if (selected) save({ ...selected, color, width: width / fit });
    };
    const remove = () => {
        if (selected) dispatch(marks.filter(m => m.id !== id));
        select(null);
    };
    const travel = (action: 'undo' | 'redo') => {
        cancelStroke.current?.();
        select(null);
        dispatch(action);
    };
    const guard = (action: () => void) => {
        if (job.current || pending) return;
        const written = commitText();
        if (dirty || written) setPending(() => action);
        else action();
    };
    const close = () => guard(closeViewer);
    const closeRef = React.useRef(close);
    closeRef.current = close;
    const requestClose = React.useCallback(() => closeRef.current(), []);
    const escape = () => {
        if (busy) return true;
        if (pending) setPending(null);
        else if (editing) cancelText();
        else if (palette) setPalette(false);
        else if (cancelStroke.current) cancelStroke.current();
        else if (selected) select(null);
        else if (dirty) close();
        else if (active) toggle();
        else return false;
        return true;
    };
    const keyDown = (event: React.KeyboardEvent) => {
        if (event.nativeEvent.isComposing || editing || busy || pending) return true;
        if (!active || event.altKey) return false;
        const key = event.key.toUpperCase();
        if (event.metaKey || event.ctrlKey) {
            if (key === 'Z') travel(event.shiftKey ? 'redo' : 'undo');
            else if (key === 'Y') travel('redo');
            else return false;
        } else if (key === ' ') {
            if (event.target instanceof Element && event.target.closest(CONTROL_SELECTOR)) return true;
            space.current = true;
        }
        else if (key === 'DELETE' || key === 'BACKSPACE') remove();
        else {
            const next = tools.find(name => shortcuts[name] === key);
            if (!next) return false;
            choose(next);
        }
        event.preventDefault();
        event.stopPropagation();
        return true;
    };

    const attach = async () => {
        if (job.current) return;
        const written = editing && flushSync(commitText);
        if (!dirty && !written) return;
        const deliver = delivery.capture();
        if (!deliver) {
            toast.error(t('chat.imageViewer.annotation.unavailable'));
            return;
        }
        const controller = new AbortController();
        job.current = controller;
        setBusy(true);
        try {
            const group = layer.current;
            const image = group?.ownerSVGElement?.parentElement?.querySelector('img');
            if (!group || !image) throw new Error('Missing image');
            const file = await exportAnnotation(image, group, filename, controller.signal);
            if (!await deliver(file, controller.signal)) throw new Error('Attachment declined');
            if (controller.signal.aborted) return;
            toast.success(t('chat.imageViewer.annotation.attached'));
            focusComposer.current = !pending || pending === closeViewer;
            (pending ?? closeViewer)();
        } catch {
            if (!controller.signal.aborted) toast.error(t('chat.imageViewer.annotation.failed'));
        } finally {
            if (job.current === controller) {
                job.current = null;
                setBusy(false);
            }
        }
    };
    return {
        finalFocus, active, toggle, tool, choose, ink, weight, style, palette, setPalette, marks, dirty, selected, select, editing, edit, cancelText,
        input, draftText, setDraftText, commitText, layer, sequence, cancelStroke, space, save, remove, travel, canUndo: !!state.past.length, canRedo: !!state.future.length,
        guard, pending, keep: () => setPending(null), busy, attach, escape, keyDown, requestClose,
    };
}
