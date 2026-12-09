import { discardFieldDictations } from '@/lib/dictation/fieldDictation';
import { afterDelay } from '@/lib/timing/afterDelay';

const editors = new Map<string, (text: string) => void>();
const waiting = new Map<string, string[]>();
const holds = new Map<string, () => void>();

let nextKey = 1;

export const createSelectionCommentDictationKey = (): string => `selection-comment:${nextKey++}`;

export const deliverSelectionCommentText = (key: string, text: string): void => {
    const editor = editors.get(key);
    if (editor) {
        editor(text);
        return;
    }
    if (holds.has(key)) waiting.set(key, [...(waiting.get(key) ?? []), text]);
};

const release = (key: string): void => {
    holds.get(key)?.();
    holds.delete(key);
};

export const endSelectionCommentDictation = (key: string): void => {
    release(key);
    waiting.delete(key);
    editors.delete(key);
    discardFieldDictations(key);
};

export const holdSelectionCommentDictation = (key: string, ms: number): void => {
    release(key);
    holds.set(key, afterDelay(ms, () => {
        holds.delete(key);
        if (!editors.has(key)) endSelectionCommentDictation(key);
    }));
};

export const isSelectionCommentDictationHeld = (key: string): boolean => holds.has(key);

export const attachSelectionCommentEditor = (key: string, insert: (text: string) => void): (() => void) => {
    release(key);
    editors.set(key, insert);
    const pending = waiting.get(key) ?? [];
    waiting.delete(key);
    for (const text of pending) insert(text);
    return () => {
        if (editors.get(key) === insert) editors.delete(key);
    };
};
