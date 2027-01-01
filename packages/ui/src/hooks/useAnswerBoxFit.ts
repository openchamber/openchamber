import React from 'react';
import { getFormCustomTextareaHeight } from '@/components/chat/formTextareaSizing';

export function useAnswerBoxFit(
    boxRef: React.RefObject<HTMLElement | null>,
    textareaRef: React.RefObject<HTMLTextAreaElement | null>,
    text: string,
    fileCount: number,
) {
    const fittedHeight = React.useRef<number | null>(null);
    const fit = React.useCallback(() => {
        const box = boxRef.current;
        const textarea = textareaRef.current;
        const wrapper = textarea?.parentElement;
        if (!box || !textarea || !wrapper) return;
        const scroller = box.closest<HTMLElement>('.overlay-scrollbar-container');
        const room = scroller ? scroller.clientHeight - (box.offsetHeight - textarea.offsetHeight) : Infinity;
        const maxHeight = getFormCustomTextareaHeight(room);
        textarea.style.maxHeight = `${maxHeight}px`;
        const atEnd = textarea.selectionEnd === textarea.value.length;
        const scrollTop = textarea.scrollTop;
        const minHeight = wrapper.style.minHeight;
        wrapper.style.minHeight = `${wrapper.offsetHeight}px`;
        try {
            textarea.style.height = '0px';
            textarea.style.overflowY = 'hidden';
            const contentHeight = textarea.scrollHeight + textarea.offsetHeight - textarea.clientHeight;
            textarea.style.height = `${getFormCustomTextareaHeight(contentHeight)}px`;
            textarea.style.overflowY = contentHeight > maxHeight ? 'auto' : 'hidden';
        } finally {
            wrapper.style.minHeight = minHeight;
            textarea.scrollTop = atEnd ? textarea.scrollHeight : scrollTop;
        }
        if (!scroller) return;
        const resized = fittedHeight.current !== null && fittedHeight.current !== box.offsetHeight;
        fittedHeight.current = box.offsetHeight;
        if (resized || box.contains(document.activeElement)) {
            (box.offsetHeight <= scroller.clientHeight ? box : textarea).scrollIntoView({ block: 'nearest' });
        }
    }, [boxRef, textareaRef]);

    React.useLayoutEffect(() => {
        const textarea = textareaRef.current;
        if (textarea && textarea === document.activeElement) textarea.setSelectionRange(textarea.value.length, textarea.value.length);
    }, [textareaRef]);

    React.useLayoutEffect(fit, [fileCount, fit, text]);

    React.useLayoutEffect(() => {
        const box = boxRef.current;
        const scroller = box?.closest('.overlay-scrollbar-container');
        if (!box || !scroller || !globalThis.ResizeObserver) return;
        const observer = new ResizeObserver(fit);
        observer.observe(scroller);
        observer.observe(box);
        return () => observer.disconnect();
    }, [boxRef, fit]);
}
