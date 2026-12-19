import { busyDotPhase } from '@/components/ui/busyDotPhase';
import { createShimmerSlot } from '@/components/ui/shimmer';
import { subscribeDurationTicker } from '@/hooks/useDurationTicker';
import { REASONING_BODY_EXIT_MS, type ReasoningScroll } from '@/hooks/useReasoningBody';
import type { ReasoningPart } from '@/lib/opencode/model';
import { afterDelay } from '@/lib/timing/afterDelay';
import { dispatchRowExpand } from '../../../lib/scroll/timelineScrollIntent';
import { createReasoningTextReader, getReasoningSummary, REASONING_TITLE_CLASS, REASONING_DESCRIPTION_CLASS } from '../../../message/parts/reasoningPresentation';
import type { StreamPhase } from '../../../message/types';
import { getReasoningReveal, subscribeReasoningReveal } from '../../../search/reasoningReveal';
import { el, iconElement, islandHost, syncAttribute, syncText } from '../dom';
import type { IslandHandle } from '../islandHub';
import type { NativeContext } from '../types';
import { renderReasoningIsland } from './reasoningIsland';

let nextContentId = 0;
const ICON_CLASS = 'h-3.5 w-3.5';
const ICON_LAYER = 'absolute inset-0 transition-opacity';
const ARROW_LAYER = `${ICON_LAYER} flex items-center justify-center`;

export function createReasoningPart(messageId: string, partId: string) {
    const blockId = partId || `${messageId}-reasoning`;
    const contentId = `oc-reasoning-${++nextContentId}`;
    const node = el('div', undefined, {
        'data-reasoning-block-id': blockId, 'data-reasoning-message-id': messageId, 'data-message-text-export-root': 'true',
    });
    const header = el('div', 'group/tool flex gap-1.5 pe-2 ps-px py-1.5 sm:py-1 rounded-xl cursor-pointer items-center', {
        role: 'button', tabindex: '0', 'aria-controls': contentId,
    });
    const leading = el('div', 'flex items-center gap-1.5 flex-shrink-0');
    const iconBox = el('div', 'relative h-3.5 w-3.5 flex-shrink-0 cursor-pointer');
    const icon = el('div');
    const arrow = el('div');
    icon.style.color = arrow.style.color = 'var(--tools-icon)';
    icon.append(iconElement('brain-ai-3', ICON_CLASS));
    iconBox.append(icon, arrow);
    const title = el('span');
    title.style.color = 'var(--tools-description)';
    const titleText = el('span');
    const description = el('div', `flex items-center gap-1 flex-1 min-w-0 ${REASONING_DESCRIPTION_CLASS}`);
    description.style.color = 'var(--tools-description)';
    const preview = el('span');
    description.append(preview);
    leading.append(iconBox, title);
    header.append(leading, description);
    node.append(header);

    let context: NativeContext;
    let part: ReasoningPart | undefined;
    let phase: StreamPhase | undefined;
    const readText = createReasoningTextReader();
    let text = '';
    let summary = '';
    let streaming = false;
    let visible = false;
    let explicit: boolean | undefined;
    let handledReveal = 0;
    let drawnExpanded: boolean | undefined;
    let drawnStreaming: boolean | undefined;
    let drawnSummary: string | undefined;
    let liveDots: HTMLSpanElement[] | undefined;
    let unsubscribeClock: (() => void) | undefined;
    const shimmer = createShimmerSlot();
    let body: { host: HTMLElement; handle: IslandHandle; props: Parameters<typeof renderReasoningIsland>[0] } | undefined;
    let cancelExit: (() => void) | undefined;
    const savedScroll: ReasoningScroll = { followEnd: true, top: 0 };

    const expanded = () => explicit ?? (streaming && (context.assistant?.expandReasoningWhileStreaming ?? false));

    function drawHeader(open: boolean) {
        if (open !== drawnExpanded) {
            drawnExpanded = open;
            header.setAttribute('aria-expanded', String(open));
            icon.className = `${ICON_LAYER} ${open ? 'opacity-0' : 'group-hover/tool:opacity-0'}`;
            arrow.className = `${ARROW_LAYER} ${open ? 'opacity-100' : 'opacity-0 group-hover/tool:opacity-100'}`;
            arrow.replaceChildren(iconElement(open ? 'arrow-down-s' : 'arrow-right-s', ICON_CLASS));
        }
        const { t } = context.i18n;
        syncAttribute(header, 'aria-label', t(open ? 'chat.reasoningTrace.collapseAria' : 'chat.reasoningTrace.expandAria'));
        const label = t('chat.reasoningTrace.thinking');
        if (streaming !== drawnStreaming) {
            drawnStreaming = streaming;
            title.className = streaming ? `flex items-center gap-1 ${REASONING_TITLE_CLASS}` : REASONING_TITLE_CLASS;
            if (streaming) {
                const dots = el('span', 'inline-flex', { 'data-busy-dots': '', 'aria-hidden': 'true' });
                liveDots = busyDotPhase(0).map((shown) => {
                    const dot = el('span', shown ? undefined : 'invisible');
                    dot.textContent = '.';
                    return dot;
                });
                dots.append(...liveDots);
                title.replaceChildren(titleText, '\u00a0', dots);
            } else {
                liveDots = undefined;
                title.replaceChildren();
            }
        }
        syncText(streaming ? titleText : title, label);
        const nextSummary = !streaming && !open ? summary : '';
        if (nextSummary !== drawnSummary) {
            drawnSummary = nextSummary;
            preview.className = nextSummary ? `min-w-0 truncate ${REASONING_DESCRIPTION_CLASS}` : 'min-w-0 flex-1';
            preview.style.color = nextSummary ? 'var(--tools-description)' : '';
            if (!nextSummary) preview.removeAttribute('style');
            syncAttribute(preview, 'title', nextSummary || undefined);
            syncText(preview, nextSummary);
        }
    }

    function syncClock() {
        const live = visible && streaming && !context.toolRows?.clockPaused;
        shimmer(live ? titleText : undefined);
        if (!live) {
            unsubscribeClock?.();
            unsubscribeClock = undefined;
        } else {
            unsubscribeClock ??= subscribeDurationTicker((_now, step) => {
                busyDotPhase(step).forEach((shown, index) => {
                    const dot = liveDots?.[index];
                    if (dot) syncAttribute(dot, 'class', shown ? undefined : 'invisible');
                });
            });
        }
    }

    function removeBody() {
        cancelExit?.();
        cancelExit = undefined;
        body?.handle.dispose();
        body?.host.remove();
        body = undefined;
    }

    function draw() {
        const open = expanded();
        drawHeader(open);
        syncClock();
        if (!open && !body) return;
        if (open && cancelExit) {
            cancelExit();
            cancelExit = undefined;
        }
        const props = { contentId, blockId, text, expanded: open, streaming, onToggle: toggle, savedScroll };
        if (!body) {
            const host = islandHost();
            node.append(host);
            body = { host, handle: context.islands.mount(host, renderReasoningIsland(props)), props };
        } else if (body.props.text !== text || body.props.expanded !== open || body.props.streaming !== streaming) {
            body.handle.update(renderReasoningIsland(props));
            body.props = props;
        }
        if (!open) {
            cancelExit ??= afterDelay(REASONING_BODY_EXIT_MS, () => {
                removeBody();
                context.islands.requestCommit?.();
            });
        }
    }

    function toggle() {
        explicit = !expanded();
        if (explicit) dispatchRowExpand(node);
        draw();
        context.islands.requestCommit?.();
    }

    function readReveal() {
        const serial = getReasoningReveal(messageId);
        if (!visible || !serial || serial === handledReveal) return false;
        handledReveal = serial;
        explicit = true;
        return true;
    }

    const unsubscribeReveal = subscribeReasoningReveal(() => {
        if (!readReveal()) return;
        draw();
        context.islands.requestCommit?.();
    });
    const keydown = (event: KeyboardEvent) => {
        if (event.key !== ' ' && event.key !== 'Enter') return;
        event.preventDefault();
        toggle();
    };
    header.addEventListener('click', toggle);
    header.addEventListener('keydown', keydown);

    return {
        node,
        update(nextPart: ReasoningPart, nextPhase: StreamPhase, nextContext: NativeContext) {
            if (part === nextPart && phase === nextPhase && context === nextContext) return visible;
            context = nextContext;
            const nextStreaming = (nextPhase === 'streaming' || nextPhase === 'cooldown') && typeof nextPart.time?.end !== 'number';
            if (nextStreaming && !streaming) {
                savedScroll.followEnd = true;
                savedScroll.top = 0;
            }
            if (part !== nextPart) text = readText(nextPart);
            if (!nextStreaming && (streaming || part !== nextPart)) summary = getReasoningSummary(text);
            part = nextPart;
            phase = nextPhase;
            streaming = nextStreaming;
            visible = streaming || text.length > 0;
            if (visible) {
                readReveal();
                draw();
            } else {
                explicit = undefined;
                handledReveal = 0;
                syncClock();
                removeBody();
            }
            return visible;
        },
        dispose() {
            unsubscribeReveal();
            unsubscribeClock?.();
            shimmer(undefined);
            header.removeEventListener('click', toggle);
            header.removeEventListener('keydown', keydown);
            removeBody();
        },
    };
}
