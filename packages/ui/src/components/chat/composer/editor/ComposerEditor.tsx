
import React from 'react';
import { history, historyKeymap, insertNewline, standardKeymap } from '@codemirror/commands';
import { Annotation, Compartment, EditorState, Prec, StateEffect, StateField, type ChangeDesc, type ChangeSet, type Extension } from '@codemirror/state';
import {
    EditorView,
    drawSelection,
    keymap,
    type KeyBinding,
} from '@codemirror/view';

import { createPortal } from 'react-dom';
import { PopupOverlayScrollbar } from '@/components/ui/AttachedOverlayScrollbar';
import { cn } from '@/lib/utils';
import type { ComposerLanguageContext } from '../language/tokenize';
import { defaultEditorAutoCorrect, type ComposerAutoCorrect } from './autocorrect';
import { composerLanguage, setLanguageContext } from './composerLanguage';
import { composerBidi } from './bidi';
import { replaceWithCaret } from './documentEdits';
import type { ComposerEditorViewStore } from './viewStore';
import { ComposerEditorView } from './ComposerEditorView';
import { composerEditorTheme, composerSelectionExtension, isCodeMirrorIOSNavigator } from './theme';
import { handleComposerHostMouseDown } from './hostMouseDown';
import { scriptAwareWordGestures } from './wordBoundaries';
import { getComposerHeightLimit, getPinnedComposerHeightLimit, isComposerContentCapped } from './heightLimit';
import { imeNewlineCleanup } from './imeNewline';
import { linkEndSeparator, markLinkEnd } from './linkEnd';
import { restoreDeferredEnterModifiers } from '../keyboardPolicy';
import { timerCaretBlink } from '@/lib/codemirror/caretBlink';
import { onNextFrame } from '@/lib/timing/onNextFrame';

export interface ComposerSelection {
    start: number;
    end: number;
}

export type PendingInput = 'none' | 'read' | 'gone';

export interface ComposerChange {
    value: string;
    settledValue: string;
    selection: ComposerSelection;
    changes: ChangeDesc;
    fromPaste: boolean;
    insertedText: string;
    fromValueProp: boolean;
    fromOtherDraft: boolean;
}

export interface ComposerEditorHandle {
    focus(options?: { preventScroll?: boolean }): void;
    blur(): void;
    isFocused(): boolean;
    getValue(): string;
    getSettledValue(): string;
    waitForPendingInput(): Promise<PendingInput>;
    getSelection(): ComposerSelection;
    setSelection(start: number, end?: number): void;
    selectAll(): void;
    insertText(text: string, options?: { paste?: boolean; linkEnd?: number }): void;
    replaceRange(from: number, to: number, text: string, selectionStart?: number, selectionEnd?: number): void;
    caretCoords(position?: number): { top: number; bottom: number; left: number } | null;
    getScrollDOM(): HTMLElement | null;
    setHeightBound(height: number | null): void;
    revealCaret(): void;
}

export interface ComposerEditorProps {
    value: string;
    valueRevision?: number;
    historyRevision?: number;
    onChange: (change: ComposerChange) => void;
    onSelectionChange?: (selection: ComposerSelection) => void;
    onKeyDown?: (event: KeyboardEvent) => boolean;
    onKeyUp?: (event: KeyboardEvent) => void;
    onFocus?: () => void;
    onBlur?: () => void;
    onPaste?: (event: ClipboardEvent) => void;
    languageContext: ComposerLanguageContext;
    placeholder?: string;
    editable?: boolean;
    spellCheck?: boolean;
    returnKeySends?: boolean;
    autoCorrect?: ComposerAutoCorrect;
    autoCapitalize?: 'none' | 'sentences';
    preserveDeferredEnterShift?: boolean;
    fillContainer?: boolean;
    maxLines?: number;
    boundSelector?: string;
    boundGapPx?: number;
    className?: string;
    contentClassName?: string;
    dataChatInput?: string;
    scriptAwareWords?: boolean;
    viewStore?: ComposerEditorViewStore;
    'aria-label'?: string;
    'data-testid'?: string;
}

function insertedTextOf(transaction: { changes: { iterChanges: (fn: (fromA: number, toA: number, fromB: number, toB: number, inserted: { toString(): string }) => void) => void } }): string {
    let inserted = '';
    transaction.changes.iterChanges((_fromA, _toA, _fromB, _toB, text) => {
        inserted += text.toString();
    });
    return inserted;
}

// external: https://code.haverbeke.berlin/codemirror/view/src/tag/6.43.15/src/input.ts Deferred synthetic key events carry no modifiers.
function isDeferredSyntheticEvent(event: KeyboardEvent): boolean {
    return Boolean((event as unknown as { synthetic?: boolean }).synthetic);
}

const historyCompartment = new Compartment();
const editableCompartment = new Compartment();
const placeholderCompartment = new Compartment();
const enterKeyHintCompartment = new Compartment();

const enterKeyHintExtension = (send: boolean): Extension => {
    if (!send) return [];
    const nav = globalThis.navigator;
    return [
        EditorView.contentAttributes.of({ enterkeyhint: 'send' }),
        nav && isCodeMirrorIOSNavigator(nav.userAgent, nav.vendor, nav.maxTouchPoints)
            ? imeNewlineCleanup() : [],
    ];
};

const composerEmptyClass = EditorView.contentAttributes.of((view) =>
    view.state.doc.length === 0 ? { class: 'cm-composer-empty' } : null);

function placeholderContentAttributes(text: string) {
    return EditorView.contentAttributes.of({
        'aria-placeholder': text,
        style: `--composer-placeholder: ${JSON.stringify(text)}`,
    });
}

const valuePropWrite = Annotation.define<true>();
const otherDraftValuePropWrite = Annotation.define<true>();
type HeldValueWrite = { merge: ChangeSet } | { draft: string; otherDraft: boolean };
const holdValueWrite = StateEffect.define<HeldValueWrite>();
const heldValueWrite = StateField.define<HeldValueWrite | null>({
    create: () => null,
    update: (held, transaction) => {
        for (const effect of transaction.effects) {
            if (effect.is(holdValueWrite)) return effect.value;
        }
        if (!held || transaction.annotation(valuePropWrite)) return null;
        return 'merge' in held && transaction.docChanged ? { merge: held.merge.map(transaction.changes) } : held;
    },
});
const settledValueOf = (state: EditorState): string => {
    const held = state.field(heldValueWrite);
    if (!held) return state.doc.toString();
    return 'merge' in held ? held.merge.apply(state.doc).toString() : held.draft;
};
const writeHeldValue = (view: EditorView) => {
    const held = view.state.field(heldValueWrite);
    if (!held || view.compositionStarted) return;
    if ('merge' in held) {
        view.dispatch({ changes: held.merge, annotations: valuePropWrite.of(true) });
        return;
    }
    view.dispatch({
        ...replaceWithCaret(view.state, 0, view.state.doc.length, held.draft),
        annotations: held.otherDraft
            ? [valuePropWrite.of(true), otherDraftValuePropWrite.of(true)]
            : valuePropWrite.of(true),
    });
    emptyUndoHistory(view);
};
// external: https://code.haverbeke.berlin/codemirror/view/src/tag/6.44.2/src/editorview.ts A transaction that changes the document drops the DOM change a composition left unread; an empty one reads it first.
const scheduleHeldValueWrite = (view: EditorView) => view.requestMeasure({
    key: heldValueWrite,
    read: () => null,
    write: () => queueMicrotask(() => {
        if (!view.state.field(heldValueWrite) || view.compositionStarted) return;
        view.dispatch({});
        queueMicrotask(() => writeHeldValue(view));
    }),
});
const unreadInput = new WeakSet<EditorView>();
type InputWait = { resolve: (input: PendingInput) => void; cancel: () => void };
const inputWaits = new WeakMap<EditorView, Set<InputWait>>();
// external: https://code.haverbeke.berlin/codemirror/view/src/tag/6.44.2/src/domobserver.ts CodeMirror reads a DOM change it holds back (an Android key, Android Chrome's composition end, WebKit's composition deletion) in a frame callback it adds when the change or its event arrives (Chrome for Android announces Backspace only in beforeinput), so the wait's frame callback goes after the last of them.
const settleInputWait = (view: EditorView, wait: InputWait) => {
    wait.cancel = onNextFrame(() => {
        inputWaits.get(view)?.delete(wait);
        unreadInput.delete(view);
        wait.resolve('read');
    });
};
const markUnreadInput = (view: EditorView) => {
    unreadInput.add(view);
    queueMicrotask(() => {
        for (const wait of inputWaits.get(view) ?? []) {
            wait.cancel();
            settleInputWait(view, wait);
        }
    });
};
const releaseInputWaits = (view: EditorView) => {
    for (const wait of inputWaits.get(view) ?? []) {
        wait.cancel();
        wait.resolve('gone');
    }
    inputWaits.delete(view);
};
const valueWritesAfterComposition: Extension = [
    heldValueWrite,
    EditorView.domEventObservers({
        beforeinput: (_event, view) => markUnreadInput(view),
        input: (_event, view) => markUnreadInput(view),
        compositionend: (_event, view) => {
            markUnreadInput(view);
            scheduleHeldValueWrite(view);
        },
    }),
    EditorView.updateListener.of((update) => {
        unreadInput.delete(update.view);
        if (!update.view.compositionStarted && update.state.field(heldValueWrite)) scheduleHeldValueWrite(update.view);
    }),
];

function changesToValue(state: EditorState, value: string): ChangeSet {
    const current = state.doc.toString();
    let from = 0;
    while (from < current.length && from < value.length && current[from] === value[from]) from += 1;
    let end = 0;
    while (end < current.length - from && end < value.length - from
        && current[current.length - 1 - end] === value[value.length - 1 - end]) end += 1;
    return state.changes({ from, to: current.length - end, insert: value.slice(from, value.length - end) });
}
const defaultAutoCorrect = defaultEditorAutoCorrect();

export const ComposerEditor = React.memo(React.forwardRef<ComposerEditorHandle, ComposerEditorProps>(
    function ComposerEditor(props, ref) {
        const {
            value,
            valueRevision,
            historyRevision,
            languageContext,
            placeholder,
            editable = true,
            spellCheck = false,
            returnKeySends = false,
            autoCorrect = defaultAutoCorrect,
            autoCapitalize = 'none',
            fillContainer = false,
            maxLines = 8,
            boundSelector,
            boundGapPx = 0,
            className,
            contentClassName,
        } = props;

        const hostRef = React.useRef<HTMLDivElement | null>(null);
        const [mountedView, setMountedView] = React.useState<EditorView | null>(null);
        const viewRef = React.useRef<EditorView | null>(null);
        const heightBoundRef = React.useRef<number | null>(null);
        const applyHeightLimitRef = React.useRef<(() => void) | null>(null);
        const revealPendingRef = React.useRef(false);

        const lastRealEnterModsRef = React.useRef({ shiftKey: false, ctrlKey: false, metaKey: false, altKey: false });
        const deferredEnterModsTimeoutRef = React.useRef<number | null>(null);
        const clearDeferredEnterModifiers = () => {
            lastRealEnterModsRef.current = { shiftKey: false, ctrlKey: false, metaKey: false, altKey: false };
            if (deferredEnterModsTimeoutRef.current !== null) {
                window.clearTimeout(deferredEnterModsTimeoutRef.current);
                deferredEnterModsTimeoutRef.current = null;
            }
        };

        const localHandlersRef = React.useRef(props);
        const store = props.viewStore ?? null;
        if (store && !store.handlers) store.handlers = { current: props };
        const handlersRef = store?.handlers ?? localHandlersRef;
        handlersRef.current = props;

        React.useLayoutEffect(() => {
            const host = hostRef.current;
            if (!host) return;

            const keptView = store?.view;
            if (keptView) {
                host.appendChild(keptView.dom);
                keptView.requestMeasure();
                viewRef.current = keptView;
                setMountedView(keptView);
                return () => {
                    releaseInputWaits(keptView);
                    keptView.dom.remove();
                    viewRef.current = null;
                    setMountedView(null);
                };
            }

            const interceptKeys: KeyBinding[] = [{
                any: (_view, event) => {
                    if (event.key === 'Enter' && isDeferredSyntheticEvent(event)) {
                        const preserveShift = handlersRef.current.preserveDeferredEnterShift !== false;
                        restoreDeferredEnterModifiers(event, lastRealEnterModsRef.current, preserveShift);
                        clearDeferredEnterModifiers();
                    }
                    return handlersRef.current.onKeyDown?.(event) ?? false;
                },
            }];

            const view = new ComposerEditorView({
                state: EditorState.create({
                    doc: handlersRef.current.value,
                    extensions: [
                        historyCompartment.of(history()),
                        drawSelection(),
                        timerCaretBlink(),
                        composerSelectionExtension(),
                        EditorView.lineWrapping,
                        Prec.highest(keymap.of(interceptKeys)),
                        handlersRef.current.scriptAwareWords ? scriptAwareWordGestures : [],
                        keymap.of([
                            { key: 'Alt-Enter', run: insertNewline },
                            // external: https://code.haverbeke.berlin/codemirror/view/src/tag/6.43.15/src/input.ts Native page movement can scroll hidden-overflow ancestors when a boundary command yields.
                            ...standardKeymap.map((binding) =>
                                binding.key === 'PageUp' || binding.key === 'PageDown'
                                    ? { ...binding, preventDefault: true }
                                    : binding),
                            ...historyKeymap,
                        ]),
                        composerLanguage(handlersRef.current.languageContext),
                        composerBidi,
                        linkEndSeparator,
                        editableCompartment.of(
                            EditorView.editable.of(handlersRef.current.editable ?? true),
                        ),
                        composerEmptyClass,
                        enterKeyHintCompartment.of(
                            enterKeyHintExtension(handlersRef.current.returnKeySends === true),
                        ),
                        placeholderCompartment.of(
                            placeholderContentAttributes(handlersRef.current.placeholder ?? ''),
                        ),
                        composerEditorTheme,
                        valueWritesAfterComposition,
                        EditorView.updateListener.of((update) => {
                            const handlers = handlersRef.current;
                            const selection = readSelection(update.state);

                            if (update.docChanged) {
                                const fromPaste = update.transactions.some(
                                    (transaction) => transaction.isUserEvent('input.paste'),
                                );
                                let insertedText = '';
                                for (const transaction of update.transactions) {
                                    insertedText += insertedTextOf(transaction);
                                }
                                handlers.onChange({
                                    value: update.state.doc.toString(),
                                    settledValue: settledValueOf(update.state),
                                    selection,
                                    changes: update.changes,
                                    fromPaste,
                                    insertedText,
                                    fromValueProp: update.transactions.every(
                                        (transaction) => !transaction.docChanged || transaction.annotation(valuePropWrite) === true,
                                    ),
                                    fromOtherDraft: update.transactions.some(
                                        (transaction) => transaction.annotation(otherDraftValuePropWrite) === true,
                                    ),
                                });
                                return;
                            }

                            if (update.selectionSet) {
                                handlers.onSelectionChange?.(selection);
                            }
                        }),
                        EditorView.domEventHandlers({
                            keyup: (event) => { handlersRef.current.onKeyUp?.(event); return false; },
                            focus: () => { handlersRef.current.onFocus?.(); return false; },
                            blur: () => { handlersRef.current.onBlur?.(); return false; },
                            paste: (event) => { handlersRef.current.onPaste?.(event); return false; },
                        }),
                        EditorView.contentAttributes.of({
                            spellcheck: String(handlersRef.current.spellCheck ?? false),
                            autocorrect: handlersRef.current.autoCorrect ?? defaultAutoCorrect,
                            autocapitalize: handlersRef.current.autoCapitalize ?? 'none',
                            ...(handlersRef.current['aria-label']
                                ? { 'aria-label': handlersRef.current['aria-label'] }
                                : {}),
                        }),
                    ] satisfies Extension[],
                }),
                parent: host,
            });

            viewRef.current = view;
            setMountedView(view);
            if (store) store.view = view;

            const trackRealEnterMods = (event: KeyboardEvent) => {
                if (event.key !== 'Enter' || isDeferredSyntheticEvent(event)) return;
                clearDeferredEnterModifiers();
                lastRealEnterModsRef.current = {
                    shiftKey: event.shiftKey,
                    ctrlKey: event.ctrlKey,
                    metaKey: event.metaKey,
                    altKey: event.altKey,
                };
                deferredEnterModsTimeoutRef.current = window.setTimeout(clearDeferredEnterModifiers, 500);
            };
            view.contentDOM.addEventListener('keydown', trackRealEnterMods);

            return () => {
                clearDeferredEnterModifiers();
                releaseInputWaits(view);
                viewRef.current = null;
                setMountedView(null);
                if (store) {
                    view.dom.remove();
                    return;
                }
                view.destroy();
            };
            // oxlint-disable-next-line react-hooks/exhaustive-deps
        }, []);

        const localHistoryEmptiedForRevision = React.useRef(historyRevision);
        if (store && !store.historyEmptiedForRevision) store.historyEmptiedForRevision = { current: historyRevision };
        const historyEmptiedForRevision = store?.historyEmptiedForRevision ?? localHistoryEmptiedForRevision;
        const writtenValueRevision = React.useRef(valueRevision);
        React.useEffect(() => {
            const view = viewRef.current;
            if (!view) return;
            const setByApp = writtenValueRevision.current !== valueRevision;
            writtenValueRevision.current = valueRevision;
            const otherDraft = historyEmptiedForRevision.current !== historyRevision;
            historyEmptiedForRevision.current = historyRevision;
            const held = view.state.field(heldValueWrite);
            const heldDraft = held !== null && 'draft' in held;
            if (view.compositionStarted) {
                if (otherDraft || (setByApp && heldDraft)) {
                    const keptOtherDraft = otherDraft || (held !== null && 'draft' in held && held.otherDraft);
                    view.dispatch({ effects: holdValueWrite.of({ draft: value, otherDraft: keptOtherDraft }) });
                }
                else if (setByApp) view.dispatch({ effects: holdValueWrite.of({ merge: changesToValue(view.state, value) }) });
                return;
            }
            if (held && !setByApp && !otherDraft) return;
            const current = view.state.doc.toString();
            if (current !== value) {
                view.dispatch({
                    ...replaceWithCaret(view.state, 0, current.length, value),
                    annotations: otherDraft
                        ? [valuePropWrite.of(true), otherDraftValuePropWrite.of(true)]
                        : valuePropWrite.of(true),
                });
                requestAnimationFrame(() => {
                    requestAnimationFrame(() => {
                        if (viewRef.current !== view) return;
                        view.scrollDOM.scrollTop = view.scrollDOM.scrollHeight;
                    });
                });
            }
            if (otherDraft || heldDraft) emptyUndoHistory(view);
        }, [value, valueRevision, historyRevision, historyEmptiedForRevision]);

        React.useEffect(() => {
            viewRef.current?.dispatch({ effects: setLanguageContext.of(languageContext) });
        }, [languageContext]);

        React.useEffect(() => {
            viewRef.current?.dispatch({
                effects: editableCompartment.reconfigure(EditorView.editable.of(editable)),
            });
        }, [editable]);

        React.useEffect(() => {
            viewRef.current?.dispatch({
                effects: placeholderCompartment.reconfigure(
                    placeholderContentAttributes(placeholder ?? ''),
                ),
            });
        }, [placeholder]);

        React.useEffect(() => {
            viewRef.current?.dispatch({
                effects: enterKeyHintCompartment.reconfigure(enterKeyHintExtension(returnKeySends === true)),
            });
        }, [returnKeySends]);

        React.useEffect(() => {
            const view = viewRef.current;
            const host = hostRef.current;
            if (!view || !host) return;

            if (fillContainer) {
                view.scrollDOM.style.maxHeight = '';
                view.scrollDOM.style.overflowY = '';
                return;
            }

            const boundEl = boundSelector ? host.closest(boundSelector) : null;
            let branch: HTMLElement | null = null;
            if (boundEl) {
                branch = host;
                while (branch.parentElement && branch.parentElement !== boundEl) {
                    branch = branch.parentElement;
                }
            }

            const applyLimit = () => {
                const lineHeight = parseFloat(
                    getComputedStyle(view.contentDOM).lineHeight || '',
                );
                if (!Number.isFinite(lineHeight) || lineHeight <= 0) return;
                const heightBound = heightBoundRef.current;
                const cap = heightBound !== null
                    ? getPinnedComposerHeightLimit(lineHeight * maxLines, heightBound, lineHeight)
                    : getComposerHeightLimit({
                        maxLinesHeight: lineHeight * maxLines,
                        boundHeight: boundEl?.clientHeight,
                        surroundingHeight: branch
                            ? branch.offsetHeight - view.scrollDOM.offsetHeight
                            : undefined,
                        boundGapPx,
                    });
                const next = `${cap}px`;
                if (view.scrollDOM.style.maxHeight !== next) {
                    view.scrollDOM.style.maxHeight = next;
                }
                const overflowY = isComposerContentCapped(
                    view.contentDOM.getBoundingClientRect().height,
                    cap,
                    lineHeight,
                ) ? 'auto' : 'hidden';
                if (view.scrollDOM.style.overflowY !== overflowY) {
                    view.scrollDOM.style.overflowY = overflowY;
                }
            };

            applyLimit();
            applyHeightLimitRef.current = applyLimit;
            const stopApplying = () => { applyHeightLimitRef.current = null; };
            if (typeof ResizeObserver === 'undefined') return stopApplying;
            const observer = new ResizeObserver(applyLimit);
            observer.observe(host);
            observer.observe(view.contentDOM);
            if (branch) observer.observe(branch);
            if (boundEl) observer.observe(boundEl);
            return () => {
                stopApplying();
                observer.disconnect();
            };
        }, [boundGapPx, boundSelector, fillContainer, maxLines]);

        React.useEffect(() => {
            const view = viewRef.current;
            if (!view) return;
            const content = view.contentDOM;
            content.setAttribute('spellcheck', String(spellCheck));
            content.setAttribute('autocorrect', autoCorrect);
            content.setAttribute('autocapitalize', autoCapitalize);
        }, [autoCapitalize, autoCorrect, spellCheck]);

        const handleHostMouseDown = React.useCallback((event: React.MouseEvent) => {
            handleComposerHostMouseDown(viewRef.current, event);
        }, []);

        React.useImperativeHandle(ref, (): ComposerEditorHandle => ({
            focus(options) {
                const view = viewRef.current;
                if (!view) return;
                view.contentDOM.focus({ preventScroll: options?.preventScroll });
            },
            blur() {
                viewRef.current?.contentDOM.blur();
            },
            isFocused() {
                return viewRef.current?.hasFocus ?? false;
            },
            getValue() {
                return viewRef.current?.state.doc.toString() ?? '';
            },
            getSettledValue() {
                return viewRef.current ? settledValueOf(viewRef.current.state) : '';
            },
            waitForPendingInput() {
                const view = viewRef.current;
                if (!view || !unreadInput.has(view)) return Promise.resolve('none');
                return new Promise<PendingInput>((resolve) => {
                    const wait: InputWait = { resolve, cancel: () => {} };
                    const waits = inputWaits.get(view) ?? new Set<InputWait>();
                    inputWaits.set(view, waits.add(wait));
                    settleInputWait(view, wait);
                });
            },
            getSelection() {
                const view = viewRef.current;
                return view ? readSelection(view.state) : { start: 0, end: 0 };
            },
            setSelection(start, end = start) {
                const view = viewRef.current;
                if (!view) return;
                const max = view.state.doc.length;
                view.dispatch({
                    selection: {
                        anchor: Math.min(Math.max(start, 0), max),
                        head: Math.min(Math.max(end, 0), max),
                    },
                });
            },
            selectAll() {
                const view = viewRef.current;
                if (!view) return;
                view.dispatch({ selection: { anchor: 0, head: view.state.doc.length } });
            },
            insertText(text, options) {
                const view = viewRef.current;
                if (!view || !text) return;
                const { from, to } = view.state.selection.main;
                const linkEnd = options?.linkEnd === undefined ? undefined : from + options.linkEnd;
                view.dispatch({
                    ...replaceWithCaret(view.state, from, to, text, linkEnd === undefined ? undefined : { anchor: linkEnd, head: linkEnd }),
                    effects: linkEnd === undefined ? undefined : markLinkEnd.of(linkEnd),
                    userEvent: options?.paste ? 'input.paste' : 'input.type',
                });
            },
            replaceRange(from, to, text, selectionStart, selectionEnd = selectionStart) {
                const view = viewRef.current;
                if (!view) return;
                const caret = selectionStart === undefined
                    ? undefined
                    : { anchor: selectionStart, head: selectionEnd ?? selectionStart };
                view.dispatch({
                    ...replaceWithCaret(view.state, from, to, text, caret),
                    userEvent: 'input.type',
                });
            },
            caretCoords(position) {
                const view = viewRef.current;
                if (!view) return null;
                const pos = position ?? view.state.selection.main.head;
                const coords = view.coordsAtPos(pos);
                return coords
                    ? { top: coords.top, bottom: coords.bottom, left: coords.left }
                    : null;
            },
            getScrollDOM() {
                return viewRef.current?.scrollDOM ?? null;
            },
            setHeightBound(height) {
                if (heightBoundRef.current === height) return;
                heightBoundRef.current = height;
                applyHeightLimitRef.current?.();
            },
            revealCaret() {
                const view = viewRef.current;
                if (!view || revealPendingRef.current) return;
                revealPendingRef.current = true;
                const reveal = () => {
                    if (viewRef.current === view && view.compositionStarted) {
                        view.contentDOM.addEventListener('compositionend', () => onNextFrame(reveal), { once: true });
                        return;
                    }
                    revealPendingRef.current = false;
                    if (viewRef.current === view && view.hasFocus) view.dispatch({ scrollIntoView: true });
                };
                onNextFrame(reveal);
            },
        }), []);

        return (
            <>
                <div
                    ref={hostRef}
                    data-testid={props['data-testid']}
                    data-chat-input={props.dataChatInput ?? 'true'}
                    onMouseDown={handleHostMouseDown}
                    className={cn(
                        'composer-editor w-full',
                        '[&_.cm-editor]:h-full',
                        fillContainer && 'flex min-h-0 flex-1 flex-col',
                        className,
                        contentClassName,
                    )}
                />
                {mountedView ? createPortal(
                    <PopupOverlayScrollbar scroller={mountedView.scrollDOM} disableHorizontal />,
                    mountedView.dom,
                ) : null}
            </>
        );
    },
));

function emptyUndoHistory(view: EditorView): void {
    view.dispatch({ effects: historyCompartment.reconfigure([]) });
    view.dispatch({ effects: historyCompartment.reconfigure(history()) });
}

function readSelection(state: EditorState): ComposerSelection {
    const range = state.selection.main;
    return { start: range.from, end: range.to };
}
