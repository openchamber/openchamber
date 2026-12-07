import type { IconName } from '@/components/icon/icons';
import { busyDotPhase } from '@/components/ui/busyDotPhase';
import { subscribeDurationTicker } from '@/hooks/useDurationTicker';
import { REASONING_BODY_EXIT_MS } from '@/hooks/useReasoningBody';
import { isInvisibleText } from '@/lib/invisibleText';
import { afterDelay } from '@/lib/timing/afterDelay';
import { dispatchRowExpand } from '../../../lib/scroll/timelineScrollIntent';
import { getReasoningSummary, REASONING_DESCRIPTION_CLASS, REASONING_TITLE_CLASS } from '../../../message/parts/reasoningPresentation';
import { el, iconElement, islandHost, syncAttribute, syncChildren, syncClass, syncText } from '../dom';
import type { IslandHandle } from '../islandHub';
import type { NativeContext } from '../types';
import { renderNoticeBody } from './noticeBodyIsland';

let nextContentId = 0;
const ICON_CLASS = 'h-3.5 w-3.5';
const EXCERPT_CLASS = `min-w-0 truncate ${REASONING_DESCRIPTION_CLASS}`;

type Presentation = {
    text: string;
    title: () => (Node | string)[];
    place?: string | undefined;
    icon: IconName;
    failed?: boolean;
    streaming?: boolean;
    expand: string;
    collapse: string;
    action?: HTMLButtonElement;
};

export function createNoticeDisclosure(blockId: string) {
    const contentId = `oc-timeline-notice-${++nextContentId}`;
    const element = el('div', undefined, { 'data-reasoning-block-id': blockId, 'data-message-text-export-root': 'true' });
    const header = el('div', 'group/tool flex gap-1.5 pe-2 ps-px py-1.5 sm:py-1 rounded-xl cursor-pointer items-center', {
        role: 'button', tabindex: '0', 'aria-controls': contentId,
    });
    const leading = el('div', 'flex items-center gap-1.5 min-w-0 max-w-full');
    const iconBox = el('div', 'relative h-3.5 w-3.5 flex-shrink-0 cursor-pointer');
    const icon = el('div');
    const arrow = el('div');
    icon.style.color = arrow.style.color = 'var(--tools-icon)';
    iconBox.append(icon, arrow);
    const title = el('span');
    title.style.color = 'var(--tools-description)';
    const place = el('span', 'max-w-[45%] truncate typography-meta text-muted-foreground');
    const description = el('div', `flex items-center gap-1 flex-1 min-w-0 ${REASONING_DESCRIPTION_CLASS}`);
    description.style.color = 'var(--tools-description)';
    const excerpt = el('span', EXCERPT_CLASS);
    excerpt.style.color = 'var(--tools-description)';
    const empty = el('span', 'min-w-0 flex-1');
    leading.append(iconBox, title);
    header.append(leading, description);
    element.append(header);

    let context: NativeContext;
    let current: Presentation;
    let explicit: boolean | undefined;
    let summary = '';
    let iconKey: string | undefined;
    const streamingTitle = el('span');
    let dots: HTMLSpanElement[] = [];
    let unsubscribe: (() => void) | undefined;
    let body: { host: HTMLElement; island: IslandHandle; props: Parameters<typeof renderNoticeBody>[0] } | undefined;
    let cancelExit: (() => void) | undefined;

    const expanded = () => explicit ?? (Boolean(current.streaming) && (context.assistant?.expandReasoningWhileStreaming ?? true));
    function clearBody() {
        cancelExit?.();
        cancelExit = undefined;
        body?.island.dispose();
        body?.host.remove();
        body = undefined;
    }
    function drawBody(open: boolean) {
        const { text, action } = current;
        const streaming = Boolean(current.streaming);
        if (!open && !streaming && !body) return;
        const props = { contentId, blockId, text, expanded: open, streaming, onToggle: toggle, action };
        if (!body) {
            const host = islandHost();
            element.append(host);
            body = { host, island: context.islands.mount(host, renderNoticeBody(props)), props };
        } else if (body.props.text !== text || body.props.expanded !== open || body.props.streaming !== streaming || body.props.action !== action) {
            body.island.update(renderNoticeBody(props));
            body.props = props;
        }
        if (open || streaming) {
            cancelExit?.();
            cancelExit = undefined;
        } else {
            cancelExit ??= afterDelay(REASONING_BODY_EXIT_MS, () => {
                clearBody();
                context.islands.requestCommit?.();
            });
        }
    }
    function draw() {
        const open = expanded();
        syncAttribute(header, 'aria-label', open ? current.collapse : current.expand);
        if (header.getAttribute('aria-expanded') !== String(open)) {
            syncAttribute(header, 'aria-expanded', String(open));
            syncClass(icon, `absolute inset-0 transition-opacity ${open ? 'opacity-0' : 'group-hover/tool:opacity-0'}`);
            syncClass(arrow, `absolute inset-0 transition-opacity flex items-center justify-center ${open ? 'opacity-100' : 'opacity-0 group-hover/tool:opacity-100'}`);
            arrow.replaceChildren(iconElement(open ? 'arrow-down-s' : 'arrow-right-s', ICON_CLASS));
        }
        syncChildren(description, [!current.streaming && !open && summary ? excerpt : empty]);
        drawBody(open);
    }
    function toggle() {
        explicit = !expanded();
        if (explicit) dispatchRowExpand(element);
        draw();
        context.islands.requestCommit?.();
    }
    function keydown(event: KeyboardEvent) {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        toggle();
    }
    function tick(_now: number, step: number) {
        busyDotPhase(step).forEach((shown, index) => syncAttribute(dots[index], 'class', shown ? undefined : 'invisible'));
    }
    header.addEventListener('click', toggle);
    header.addEventListener('keydown', keydown);

    return {
        element,
        update(input: Presentation, nextContext: NativeContext) {
            const changedText = current?.text !== input.text || current?.streaming !== input.streaming;
            current = input;
            context = nextContext;
            if (!input.streaming && isInvisibleText(input.text)) {
                unsubscribe?.();
                unsubscribe = undefined;
                clearBody();
                return false;
            }
            const key = `${input.icon}:${Boolean(input.failed)}`;
            if (key !== iconKey) {
                iconKey = key;
                icon.replaceChildren(iconElement(input.icon, input.failed ? `${ICON_CLASS} text-[var(--status-error)]` : ICON_CLASS));
            }
            const nodes = input.title();
            if (input.streaming && dots.length === 0) {
                const wrap = el('span', 'inline-flex', { 'data-busy-dots': '', 'aria-hidden': 'true' });
                dots = busyDotPhase(0).map((shown) => {
                    const dot = el('span', shown ? undefined : 'invisible');
                    dot.textContent = '.';
                    return dot;
                });
                wrap.append(...dots);
                title.replaceChildren(streamingTitle, '\u00a0', wrap);
            } else if (!input.streaming) dots = [];
            const titleTarget = input.streaming ? streamingTitle : title;
            if (titleTarget.childNodes.length !== nodes.length || nodes.some((node, index) => {
                const child = titleTarget.childNodes[index];
                return typeof node === 'string' ? child.nodeType !== Node.TEXT_NODE || child.textContent !== node : !child.isEqualNode(node);
            })) titleTarget.replaceChildren(...nodes);
            syncClass(title, input.streaming ? `flex items-center gap-1 ${REASONING_TITLE_CLASS}` : `min-w-0 truncate ${REASONING_TITLE_CLASS}`);
            syncAttribute(title, 'title', input.streaming ? undefined : title.textContent ?? undefined);
            if (input.place) {
                syncText(place, input.place);
                syncAttribute(place, 'title', input.place);
            }
            syncChildren(leading, input.place ? [iconBox, title, place] : [iconBox, title]);
            if (!input.streaming || context.toolRows?.clockPaused) {
                unsubscribe?.();
                unsubscribe = undefined;
            } else unsubscribe ??= subscribeDurationTicker(tick);
            if (changedText && !input.streaming) {
                summary = getReasoningSummary(input.text);
                syncText(excerpt, summary);
                syncAttribute(excerpt, 'title', summary);
            }
            draw();
            return true;
        },
        dispose() {
            unsubscribe?.();
            clearBody();
            header.removeEventListener('click', toggle);
            header.removeEventListener('keydown', keydown);
        },
    };
}
