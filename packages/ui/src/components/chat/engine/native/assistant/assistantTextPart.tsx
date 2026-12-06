import { z } from 'zod';
import type { ReasoningPart, TextPart } from '@/lib/opencode/model';
import { isInvisibleText } from '@/lib/invisibleText';
import { afterDelay } from '@/lib/timing/afterDelay';
import { cn } from '@/lib/utils';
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

const REPLY_REVEAL_INTERVAL_MS = 400;

const legacyText = z.string();

function partText(part: TextPart | ReasoningPart): string {
    const source = part.text ?? '';
    if (!('content' in part) && !('value' in part)) return source;
    const content = 'content' in part ? legacyText.safeParse(part.content).data ?? '' : '';
    const value = 'value' in part ? legacyText.safeParse(part.value).data ?? '' : '';
    const text = content.length > source.length ? content : source;
    return value.length > text.length ? value : text;
}

export function createAssistantTextPart(anchor: Comment, onShowPopup: (content: ToolPopupContent) => void) {
    const element = el('div');
    let input: TextPartInput | undefined;
    let context: NativeContext;
    let source = '';
    let revealed = '';
    let display: string | undefined;
    let streaming = false;
    let finalized = false;
    let lastEmitAt = 0;
    let cancelReveal: (() => void) | undefined;
    let markdown: NativeMarkdownView | undefined;
    let resultCard: IslandHandle | undefined;
    let markdownDirectory: string | undefined;
    let markdownLinks: NonNullable<NativeContext['assistant']>['guestLinks'] | null | undefined;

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

    function paint(force = false) {
        if (!input) return;
        const committed = resolveAssistantDisplayText({ textContent: source, throttledTextContent: revealed, isStreaming: streaming });
        const nextDisplay = streaming && display !== undefined && committed.length < display.length ? display : committed;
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
            if (!markdown || markdownDirectory !== context.directory || markdownLinks !== links) {
                markdown?.dispose();
                markdown?.element.remove();
                markdownDirectory = context.directory;
                markdownLinks = links;
                markdown = new NativeMarkdownView({
                    messageId, directory: context.directory, variant: reasoning ? 'reasoning' : 'assistant',
                    get sessionId() { return finalized ? input?.part.sessionID : undefined; },
                    unsettledPart: !finalized, enableFileReferences: finalized, onShowPopup, guestLinks: links,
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
                lastEmitAt = Date.now();
                paint(true);
                return;
            }
            if (force) paint(true);
            if (revealed === source || cancelReveal) return;
            const emit = () => {
                cancelReveal = undefined;
                lastEmitAt = Date.now();
                revealed = getStreamingThrottleText(revealed, source, streaming, false);
                paint();
                context.islands.requestCommit?.();
            };
            const shown = display !== undefined && !isInvisibleText(display);
            const delay = shown ? REPLY_REVEAL_INTERVAL_MS - (Date.now() - lastEmitAt) : 0;
            if (delay > 0) cancelReveal = afterDelay(delay, emit);
            else emit();
        },
        dispose() {
            clearTimer();
            clearContent();
            element.remove();
        },
    };
}
