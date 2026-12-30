import { z } from 'zod';
import type { ReasoningPart, TextPart } from '@/lib/opencode/model';
import { isInvisibleText } from '@/lib/invisibleText';
import { onNextFrame } from '@/lib/timing/onNextFrame';
import { cn } from '@/lib/utils';
import { GROW_DURATION_S, HeightMotion, isUnseen, prefersReducedMotion } from '../../heightMotion';
import { getStreamingThrottleText } from '../../../hooks/useStreamingTextThrottle';
import { GeneratedJsonResultCard } from '../../../message/parts/GeneratedJsonResultCard';
import { parseGeneratedJsonResult } from '../../../message/parts/generatedJsonResult';
import { resolveAssistantDisplayText, resolveAssistantTextStreaming } from '../../../message/parts/assistantTextVisibility';
import type { StreamPhase, ToolPopupContent } from '../../../message/types';
import { el, syncAttribute, syncClass } from '../dom';
import type { IslandHandle } from '../islandHub';
import { NativeMarkdownView } from '../markdown';
import type { NativeContext } from '../types';

type TextPartInput = {
    part: TextPart | ReasoningPart;
    messageId: string;
    streamPhase: StreamPhase;
    start: number;
    end: number | undefined;
};

const legacyText = z.string();

function partText(part: TextPart | ReasoningPart): string {
    const source = part.text ?? '';
    if (!('content' in part) && !('value' in part)) return source;
    const content = 'content' in part ? legacyText.safeParse(part.content).data ?? '' : '';
    const value = 'value' in part ? legacyText.safeParse(part.value).data ?? '' : '';
    const text = content.length > source.length ? content : source;
    return value.length > text.length ? value : text;
}

const holdsSelection = (element: HTMLElement): boolean => {
    const selection = element.ownerDocument.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) return false;
    return selection.getRangeAt(0).intersectsNode(element);
};

export function createAssistantTextPart(anchor: Comment, onShowPopup: (content: ToolPopupContent) => void) {
    const element = el('div');
    let input: TextPartInput | undefined;
    let context: NativeContext;
    let source = '';
    let revealed = '';
    let display: string | undefined;
    let streaming = false;
    let finalized = false;
    let cancelReveal: (() => void) | undefined;
    let markdown: NativeMarkdownView | undefined;
    let resultCard: IslandHandle | undefined;
    let markdownDirectory: string | undefined;
    let markdownLinks: NonNullable<NativeContext['assistant']>['guestLinks'] | null | undefined;
    let markdownWidgets: NonNullable<NativeContext['assistant']>['inlineWidgets'] | null | undefined;
    let growth: HeightMotion | null = null;
    let growthTarget: HTMLElement | null = null;

    function computeDisplay(): string | undefined {
        if (!input) return undefined;
        const committed = resolveAssistantDisplayText({ textContent: source, throttledTextContent: revealed, isStreaming: streaming });
        return streaming && display !== undefined && committed.length < display.length ? display : committed;
    }

    function paintGrowing(force = false) {
        const nextDisplay = computeDisplay();
        if (nextDisplay === undefined || (!force && nextDisplay === display)) return;
        const canAnimate = !prefersReducedMotion() && !isUnseen(element) && element.closest('[data-timeline-reveal="pending"]') === null;
        const shown = element.isConnected && display !== undefined && !isInvisibleText(display);
        const prevLast = markdown?.lastBlock ?? null;
        const measured = canAnimate && shown;
        const prevLastHeight = measured && prevLast ? prevLast.getBoundingClientRect().height : 0;
        const before = measured ? element.getBoundingClientRect().height : 0;
        const shownBefore = display;
        if (isUnseen(element)) growth?.finish();
        paint(force, nextDisplay);
        if (!canAnimate || display === shownBefore || !element.isConnected) return;
        const nextLast = markdown?.lastBlock ?? null;
        if (growth && (growthTarget === element || growthTarget === nextLast)) {
            growth.keepChasing();
            return;
        }
        if (shown && before <= 0) return;
        const velocity = growth?.velocity ?? 0;
        growth?.finish();
        if (markdown?.awaitsIslands) {
            startGrowth(element, before, velocity);
            return;
        }
        const grown = element.scrollHeight - before;
        const lastFrom = nextLast === prevLast ? prevLastHeight : 0;
        const onlyLastGrew = shown && nextLast !== null && Math.abs(nextLast.scrollHeight - lastFrom - grown) < 1;
        if (grown < 1) return;
        startGrowth(onlyLastGrew ? nextLast : element, onlyLastGrew ? lastFrom : before, velocity);
    }

    function startGrowth(target: HTMLElement, from: number, velocity: number) {
        growthTarget = target;
        growth = new HeightMotion({
            element: target,
            from,
            velocity,
            open: true,
            durationS: GROW_DURATION_S,
            fold: false,
            natural: () => target.scrollHeight,
            viewport: () => element.closest('[data-transcript]')?.getBoundingClientRect() ?? null,
            onRest: () => {
                growth = null;
                growthTarget = null;
            },
        });
    }

    function clearTimer() {
        cancelReveal?.();
        cancelReveal = undefined;
    }

    function clearContent() {
        markdown?.dispose();
        markdown?.element.remove();
        markdown = undefined;
        resultCard?.dispose();
        resultCard = undefined;
    }

    function paint(force = false, precomputed?: string) {
        if (!input) return;
        const nextDisplay = precomputed ?? computeDisplay();
        if (nextDisplay === undefined) return;
        if (!force && nextDisplay === display) return;
        display = nextDisplay;
        if (isInvisibleText(display)) {
            clearContent();
            element.remove();
            return;
        }

        const { part, messageId, start, end } = input;
        const ranged = start > 0 || end !== undefined;
        const result = !streaming && finalized && !ranged ? parseGeneratedJsonResult(display) : null;
        if (result) {
            syncClass(element, 'group/assistant-text relative my-1 break-words');
            for (const attribute of ['data-answer-continues', 'data-answer-part', 'data-reasoning-message-id', 'data-reasoning-block-id', 'data-streaming-reply']) {
                syncAttribute(element, attribute, undefined);
            }
            const card = <GeneratedJsonResultCard result={result} />;
            markdown?.dispose();
            markdown?.element.remove();
            markdown = undefined;
            if (resultCard) resultCard.update(card);
            else resultCard = context.islands.mount(element, card);
        } else {
            resultCard?.dispose();
            resultCard = undefined;
            const reasoning = part.type === 'reasoning';
            syncClass(element, cn('group/assistant-text relative break-words', !start && 'mt-1', end === undefined && 'mb-1'));
            syncAttribute(element, 'data-answer-continues', start ? '' : undefined);
            syncAttribute(element, 'data-answer-part', ranged ? `${messageId}:${part.id}` : undefined);
            syncAttribute(element, 'data-reasoning-message-id', reasoning ? messageId : undefined);
            syncAttribute(element, 'data-reasoning-block-id', reasoning ? part.id || `${messageId}-reasoning` : undefined);
            syncAttribute(element, 'data-streaming-reply', streaming && !reasoning ? '' : undefined);
            const links = reasoning ? null : context.assistant?.guestLinks;
            const widgets = reasoning ? null : context.assistant?.inlineWidgets;
            if (!markdown || markdownDirectory !== context.directory || markdownLinks !== links || markdownWidgets !== widgets) {
                markdown?.dispose();
                markdown?.element.remove();
                markdownDirectory = context.directory;
                markdownLinks = links;
                markdownWidgets = widgets;
                markdown = new NativeMarkdownView({
                    messageId, directory: context.directory, variant: reasoning ? 'reasoning' : 'assistant',
                    get sessionId() { return finalized ? input?.part.sessionID : undefined; },
                    unsettledPart: !finalized, enableFileReferences: finalized, onShowPopup, guestLinks: links, inlineWidgets: widgets,
                    theme: context.assistant?.theme,
                    onAsyncUpdate: () => context.islands.requestCommit?.(),
                }, context.islands);
                element.append(markdown.element);
            }
            if (context.assistant?.theme) markdown.setTheme(context.assistant.theme);
            markdown.setFileReferences(finalized);
            markdown.update(display, streaming);
        }
        if (element.parentNode !== anchor.parentNode) anchor.before(element);
    }

    return {
        get visibleElement() {
            return display !== undefined && !isInvisibleText(display) ? element : null;
        },
        update(next: TextPartInput, nextContext: NativeContext) {
            const previous = input;
            const force = !previous || previous.start !== next.start || previous.end !== next.end
                || context.directory !== nextContext.directory || context.assistant !== nextContext.assistant;
            if (!force && previous.part === next.part && previous.streamPhase === next.streamPhase) return;
            context = nextContext;
            input = next;
            const nextSource = partText(next.part).slice(next.start, next.end);
            const nextFinalized = next.part.time?.end !== undefined;
            const nextStreaming = resolveAssistantTextStreaming({ streamPhase: next.streamPhase, isFinalized: nextFinalized });
            const phaseChanged = streaming !== nextStreaming || finalized !== nextFinalized;
            streaming = nextStreaming;
            finalized = nextFinalized;
            if (!force && !phaseChanged && nextSource === source) return;
            source = nextSource;

            const changedRange = previous && (previous.start !== next.start || previous.end !== next.end);
            if (!previous || phaseChanged || !streaming || changedRange) {
                clearTimer();
                if (changedRange) {
                    display = undefined;
                    clearContent();
                }
                revealed = getStreamingThrottleText(revealed, source, streaming && Boolean(previous) && !changedRange, false);
                if (previous && !changedRange) paintGrowing(true);
                else paint(true);
                return;
            }
            if (force) paint(true);
            const unseen = isUnseen(element);
            if (unseen) clearTimer();
            if (revealed === source || cancelReveal) return;
            const emit = () => {
                const pending = cancelReveal;
                cancelReveal = undefined;
                pending?.();
                if (holdsSelection(element)) {
                    const owner = element.ownerDocument;
                    const retry = () => { if (!holdsSelection(element)) emit(); };
                    owner.addEventListener('selectionchange', retry);
                    cancelReveal = () => owner.removeEventListener('selectionchange', retry);
                    return;
                }
                revealed = getStreamingThrottleText(revealed, source, streaming, false);
                paintGrowing();
                context.islands.requestCommit?.();
            };
            if (!unseen && display !== undefined && !isInvisibleText(display)) cancelReveal = onNextFrame(emit);
            else emit();
        },
        dispose() {
            growth?.finish();
            clearTimer();
            clearContent();
            element.remove();
        },
    };
}
