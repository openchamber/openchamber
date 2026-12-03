import React from 'react';

import type { TranscriptList } from '@/components/chat/engine/transcriptList';

type SelectionEnd = { node: Node; offset: number };

const elementOf = (end: SelectionEnd): Element | null => (end.node instanceof Element ? end.node : end.node.parentElement);

const caretRect = (end: SelectionEnd): DOMRect | undefined => {
    const length = end.node instanceof CharacterData ? end.node.length : end.node.childNodes.length;
    if (end.offset > length) return undefined;
    const range = document.createRange();
    range.setStart(end.node, end.offset);
    return range.getClientRects()[0] ?? elementOf(end)?.getBoundingClientRect();
};

const isHidden = (end: SelectionEnd): boolean => {
    const element = elementOf(end);
    const rect = caretRect(end);
    if (!element?.isConnected || !rect) return false;
    const hit = document.elementFromPoint(rect.left + 1, rect.top + rect.height / 2);
    return !hit || !(element.contains(hit) || hit.contains(element));
};

const fixedEnd = (ends: readonly SelectionEnd[], focus: SelectionEnd): SelectionEnd | undefined => {
    const top = caretRect(focus)?.top ?? 0;
    const distance = (end: SelectionEnd) => Math.abs((caretRect(end)?.top ?? top) - top);
    return [...ends].sort((a, b) => distance(b) - distance(a))[0];
};

export const useTranscriptSelectionHold = (engineRef: React.RefObject<TranscriptList | null>, scroller: HTMLElement | null): void => {
    React.useEffect(() => {
        if (!scroller) return;
        let ends: SelectionEnd[] = [];
        let held: string[] = [];
        let releaseHeld: (() => void) | undefined;
        const hold = (keys: string[]) => {
            if (held.join('\n') === keys.join('\n')) return;
            held = keys;
            const previous = releaseHeld;
            releaseHeld = keys.length > 0 ? engineRef.current?.hold(keys) : undefined;
            previous?.();
        };
        const release = () => {
            ends = [];
            hold([]);
        };
        const selectionChange = () => {
            const engine = engineRef.current;
            const selection = document.getSelection();
            if (!engine || !selection || selection.isCollapsed || !selection.anchorNode || !selection.focusNode) {
                release();
                return;
            }
            const anchorKey = engine.rowKeyOfNode(selection.anchorNode);
            const focusKey = engine.rowKeyOfNode(selection.focusNode);
            if (anchorKey === null && focusKey !== null) {
                const fixed = fixedEnd(ends, { node: selection.focusNode, offset: selection.focusOffset });
                if (fixed && isHidden(fixed)) {
                    selection.setBaseAndExtent(fixed.node, fixed.offset, selection.focusNode, selection.focusOffset);
                    return;
                }
            }
            if (anchorKey === null && focusKey === null) {
                if (!scroller.contains(selection.anchorNode) && !scroller.contains(selection.focusNode)) release();
                return;
            }
            if (anchorKey !== null) {
                ends = [{ node: selection.anchorNode, offset: selection.anchorOffset }];
                if (focusKey !== null) ends.push({ node: selection.focusNode, offset: selection.focusOffset });
            }
            const indexes = [...held, anchorKey, focusKey]
                .filter((key): key is string => key !== null)
                .map((key) => engine.indexOfKey(key))
                .filter((index) => index >= 0);
            if (indexes.length === 0) return;
            hold(engine.rows.slice(Math.min(...indexes), Math.max(...indexes) + 1).map((row) => row.key));
        };
        document.addEventListener('selectionchange', selectionChange);
        return () => {
            document.removeEventListener('selectionchange', selectionChange);
            releaseHeld?.();
        };
    }, [engineRef, scroller]);
};
