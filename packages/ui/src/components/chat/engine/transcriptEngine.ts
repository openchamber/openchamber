import type { StoreApi } from 'zustand';
import type { Message, Part, ToolPart } from '@/lib/opencode/model';
import { getToolMetadata } from '@/lib/toolHelpers';
import { afterDelay } from '@/lib/timing/afterDelay';
import { onEachFrame } from '@/lib/timing/onEachFrame';
import { copyTextToClipboard } from '@/lib/clipboard';
import { getToolDescription } from '../message/parts/toolRow/toolDescriptions';
import { subscribeDirectorySessionMessages, type DirectoryStore } from '@/sync/child-store';
import { streamPerfCount } from '@/stores/utils/streamDebug';
import { commitStreamedText } from '../lib/streamTextCommit';
import { createFollowGlide, type FollowGlide } from '../lib/scroll/followGlide';
import { resolveFollowStop } from '../lib/scroll/followScroll';
import { iconElement, toolIconName } from './engineIcons';
import { StreamedMarkdownView } from './streamedMarkdown';

const REVEAL_INTERVAL_MS = 400;
const END_BAND_PX = 40;
const REPLY_STOP_GAP_PX = 16;
const ROW_INTRINSIC_SIZE = 'auto 160px';

const MESSAGE_TEXT_CLASS = 'message-content-text leading-relaxed overflow-hidden text-foreground/90 [&_p:last-child]:mb-0 [&_ul:last-child]:mb-0 [&_ol:last-child]:mb-0';
const TOOL_ROW_CLASS = 'group/tool flex gap-1.5 pe-2 ps-px py-1.5 sm:py-1 rounded-xl items-center cursor-pointer';
const TOOL_META_CLASS = 'typography-meta !text-[length:var(--text-meta)] !leading-5 sm:!leading-6 tracking-normal';

type EngineStats = { frames: number; rowUpdates: number; reveals: number; parsedChars: number };

export type EngineContext = {
    directory: string;
    t: Parameters<typeof getToolDescription>[3];
};

const div = (className?: string, attrs?: Record<string, string>): HTMLDivElement => {
    const node = document.createElement('div');
    if (className) node.className = className;
    if (attrs) for (const name in attrs) node.setAttribute(name, attrs[name]);
    return node;
};

const readText = (part: Part): string => (part.type === 'text' || part.type === 'reasoning' ? part.text : '');

const isRenderedRole = (message: Message): boolean => message.role === 'user' || message.role === 'assistant';

const messageCompleted = (message: Message): boolean => (
    message.role !== 'assistant' || message.time.completed !== undefined
);

class TextPartView {
    readonly element: HTMLDivElement;
    private readonly markdown = new StreamedMarkdownView();
    private latest = '';
    private streaming = false;
    private lastReveal = 0;
    private cancelReveal: (() => void) | null = null;

    constructor(private readonly engine: TranscriptEngine) {
        this.element = div('group/assistant-text relative break-words mt-1 mb-1');
        const content = div('markdown-content break-words w-full min-w-0 leading-relaxed', {
            'data-markdown-content': '',
            'data-code-wrap': 'true',
            'data-table-wrap': 'true',
        });
        content.appendChild(this.markdown.element);
        this.element.appendChild(content);
    }

    update(part: Part, streaming: boolean): void {
        this.latest = readText(part);
        this.streaming = streaming && !(part.type === 'text' && part.time?.end !== undefined);
        if (this.streaming) this.element.setAttribute('data-streaming-reply', '');
        else this.element.removeAttribute('data-streaming-reply');
        if (!this.streaming) {
            this.clearTimer();
            this.show(this.latest);
            return;
        }
        if (this.cancelReveal) return;
        const wait = this.lastReveal + REVEAL_INTERVAL_MS - performance.now();
        if (wait <= 0) this.reveal();
        else this.cancelReveal = afterDelay(wait, () => { this.cancelReveal = null; this.reveal(); });
    }

    private reveal(): void {
        this.lastReveal = performance.now();
        this.engine.stats.reveals += 1;
        const committed = commitStreamedText(this.latest);
        if (committed.length > this.markdown.text.length && committed.startsWith(this.markdown.text)) {
            this.show(committed);
        }
    }

    private show(text: string): void {
        const before = this.markdown.parsedChars;
        if (this.markdown.update(text)) {
            this.engine.stats.parsedChars += this.markdown.parsedChars - before;
            this.engine.contentChanged('text');
        }
    }

    private clearTimer(): void {
        this.cancelReveal?.();
        this.cancelReveal = null;
    }

    dispose(): void {
        this.clearTimer();
    }
}

class ToolPartView {
    readonly element: HTMLDivElement;
    private readonly title: HTMLSpanElement;
    private readonly summary: HTMLSpanElement;
    private signature = '';

    constructor(part: ToolPart, private readonly context: EngineContext) {
        this.element = div();
        const row = div(TOOL_ROW_CLASS, { role: 'button', tabindex: '0', 'data-engine-action': 'tool' });
        const lead = div('flex gap-1.5 items-center flex-shrink-0');
        const iconBox = div('relative h-5 w-3.5 flex-shrink-0 cursor-pointer');
        const icon = div('absolute inset-0 flex items-center justify-center transition-opacity group-hover/tool:opacity-0');
        icon.style.color = 'var(--tools-icon)';
        icon.appendChild(iconElement(toolIconName(part.tool), 'h-3.5 w-3.5 flex-shrink-0'));
        const chevron = div('absolute inset-0 transition-opacity flex items-center justify-center opacity-0 group-hover/tool:opacity-100');
        const chevronIcon = iconElement('arrow-right-s', 'h-3.5 w-3.5');
        chevronIcon.setAttribute('data-directional', '');
        chevron.appendChild(chevronIcon);
        iconBox.append(icon, chevron);
        const titleBox = div('flex items-center min-w-0 flex-1 gap-2');
        this.title = document.createElement('span');
        this.title.className = `transition-opacity duration-200 ${TOOL_META_CLASS} font-normal flex-shrink-0`;
        this.title.style.color = 'var(--tools-description)';
        titleBox.appendChild(this.title);
        lead.append(iconBox, titleBox);
        const tail = div(`flex items-center gap-1 flex-1 min-w-0 ${TOOL_META_CLASS}`);
        tail.style.color = 'var(--tools-description)';
        const summaryBox = div('flex items-center gap-1 flex-1 min-w-0');
        this.summary = document.createElement('span');
        this.summary.className = `min-w-0 truncate ${TOOL_META_CLASS}`;
        this.summary.style.color = 'var(--tools-title)';
        summaryBox.appendChild(this.summary);
        tail.appendChild(summaryBox);
        row.append(lead, tail);
        this.element.appendChild(row);
        this.update(part);
    }

    update(part: ToolPart): boolean {
        const title = getToolMetadata(part.tool).displayName;
        const summary = getToolDescription(part, part.state, this.context.directory, this.context.t);
        const signature = `${part.state.status}\u0000${title}\u0000${summary}`;
        if (signature === this.signature) return false;
        this.signature = signature;
        this.title.textContent = title;
        this.title.title = title;
        this.summary.textContent = summary;
        this.summary.title = summary;
        this.element.setAttribute('data-tool-status', part.state.status);
        return true;
    }
}

type PartView = { kind: 'text'; view: TextPartView } | { kind: 'tool'; view: ToolPartView };

class MessageRowView {
    readonly element: HTMLDivElement;
    private readonly body: HTMLDivElement;
    private readonly parts = new Map<string, PartView>();
    private partsRef: Part[] | undefined;
    private messageRef: Message | undefined;

    constructor(private readonly engine: TranscriptEngine, readonly message: Message, turnId: string) {
        this.element = div(undefined, { 'data-list-row': `msg:${message.id}`, 'data-engine-row': '' });
        this.element.style.contentVisibility = 'auto';
        this.element.style.containIntrinsicSize = ROW_INTRINSIC_SIZE;
        const row = div('relative w-full', { 'data-turn-row': turnId, 'data-row-key': `msg:${message.id}` });
        const group = div('group w-full pt-0 pb-0', { id: `message-${message.id}`, 'data-message-id': message.id });
        const column = div('chat-message-column relative');
        const relative = div('relative');
        const root = div('relative w-full group/message', { 'data-message-text-export-root': 'true', 'data-chat-quote-root': 'true' });
        root.style.contain = 'layout';
        const wrap = div();
        this.body = div(MESSAGE_TEXT_CLASS);
        wrap.appendChild(this.body);
        root.appendChild(wrap);
        relative.appendChild(root);
        column.appendChild(relative);
        group.appendChild(column);
        row.appendChild(group);
        this.element.appendChild(row);
    }

    update(message: Message, parts: Part[] | undefined): void {
        if (message === this.messageRef && parts === this.partsRef) return;
        this.messageRef = message;
        this.partsRef = parts;
        this.engine.stats.rowUpdates += 1;
        const streaming = !messageCompleted(message);
        let cursor: Element | null = this.body.firstElementChild;
        let changed = false;
        const shown = new Set<string>();
        for (const part of parts ?? []) {
            let view = this.parts.get(part.id);
            if (part.type === 'text' || part.type === 'reasoning') {
                if (part.type === 'reasoning' || readText(part).trim().length === 0) continue;
                if (!view) {
                    view = { kind: 'text', view: new TextPartView(this.engine) };
                    this.parts.set(part.id, view);
                }
                if (view.kind === 'text') view.view.update(part, streaming);
            } else if (part.type === 'tool') {
                if (!view) {
                    view = { kind: 'tool', view: new ToolPartView(part, this.engine.context) };
                    this.parts.set(part.id, view);
                    changed = true;
                } else if (view.kind === 'tool' && view.view.update(part)) {
                    changed = true;
                }
            } else {
                continue;
            }
            shown.add(part.id);
            const element = view.view.element;
            if (element !== cursor) {
                this.body.insertBefore(element, cursor);
                changed = true;
            } else {
                cursor = cursor.nextElementSibling;
            }
        }
        for (const [id, view] of this.parts) {
            if (shown.has(id)) continue;
            if (view.kind === 'text') view.view.dispose();
            view.view.element.remove();
            this.parts.delete(id);
            changed = true;
        }
        if (changed) this.engine.contentChanged('rows');
    }

    dispose(): void {
        for (const view of this.parts.values()) if (view.kind === 'text') view.view.dispose();
    }
}

class UserRowView {
    readonly element: HTMLDivElement;
    private readonly text: StreamedMarkdownView;
    private partsRef: Part[] | undefined;

    constructor(readonly message: Message) {
        this.element = div(undefined, { 'data-list-row': `turn:${message.id}`, 'data-engine-row': '' });
        this.element.style.contentVisibility = 'auto';
        this.element.style.containIntrinsicSize = ROW_INTRINSIC_SIZE;
        const section = document.createElement('section');
        section.className = 'relative w-full';
        section.id = `turn-${message.id}`;
        section.setAttribute('data-turn-id', message.id);
        section.setAttribute('data-scroll-spy-id', message.id);
        const group = div('group w-full pt-4 pb-0', { id: `message-${message.id}`, 'data-message-id': message.id });
        const column = div('chat-message-column relative');
        const shell = div('relative flex flex-col items-end group/user-shell', { 'data-message-select-unit': `prompt:${message.id}` });
        const max = div('max-w-[85%]');
        const bubble = div('px-5 py-3 shadow-none border border-primary/5', { 'data-user-message-bubble': '' });
        bubble.style.backgroundColor = 'var(--chat-user-message-bg)';
        bubble.style.borderBottomRightRadius = 'var(--radius-sm)';
        const inner = div('relative w-full group/message');
        inner.style.contain = 'layout';
        const textBox = div('leading-relaxed text-foreground/90 text-base overflow-hidden scrollbar-none');
        const clamp = div('break-words font-sans typography-markdown-body');
        const content = div('markdown-content break-words w-full min-w-0 leading-relaxed', { 'data-markdown-content': '' });
        this.text = new StreamedMarkdownView();
        content.appendChild(this.text.element);
        clamp.appendChild(content);
        textBox.appendChild(clamp);
        inner.appendChild(textBox);
        bubble.appendChild(inner);
        max.appendChild(bubble);
        shell.appendChild(max);
        const actions = div('group/user-actions flex items-start justify-end h-8 pt-2', { 'data-user-message-actions': '' });
        const time = document.createElement('span');
        time.className = 'me-1 flex items-center gap-1 typography-meta tabular-nums text-muted-foreground opacity-0 transition-opacity duration-150 group-hover/user-shell:opacity-100';
        const created = new Date(message.time.created);
        const label = created.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
        time.setAttribute('aria-label', label);
        time.append(iconElement('time', 'size-3'), document.createTextNode(label));
        actions.appendChild(time);
        column.append(shell, actions);
        group.appendChild(column);
        section.appendChild(group);
        this.element.appendChild(section);
    }

    update(_message: Message, parts: Part[] | undefined): void {
        if (parts === this.partsRef) return;
        this.partsRef = parts;
        const text = (parts ?? [])
            .filter((part) => part.type === 'text')
            .map(readText)
            .join('\n\n');
        this.text.update(text);
    }

    dispose(): void {}
}

type RowView = MessageRowView | UserRowView;

export class TranscriptEngine {
    readonly stats: EngineStats = { frames: 0, rowUpdates: 0, reveals: 0, parsedChars: 0 };
    private readonly rows = new Map<string, RowView>();
    private readonly dirty = new Set<string>();
    private structureDirty = true;
    private cancelFrame: (() => void) | null = null;
    private rendering = false;
    private unsubscribe: (() => void) | null = null;
    private following = true;
    private grew = false;
    private textGrew = false;
    private stoppedReply: Element | null = null;
    private landing = false;
    private firstPaint = true;
    private readonly glide: FollowGlide;
    private readonly onScroll = () => this.trackEnd();
    private readonly onWheel = (event: WheelEvent) => {
        if (event.deltaY >= 0) return;
        this.following = false;
        this.landing = false;
        this.glide.stop();
    };
    private readonly onClick = (event: MouseEvent) => this.handleAction(event);

    constructor(
        private readonly scroller: HTMLElement,
        private readonly list: HTMLElement,
        private readonly store: StoreApi<DirectoryStore>,
        private readonly sessionId: string,
        readonly context: EngineContext,
    ) {
        this.glide = createFollowGlide({
            node: scroller,
            shouldContinue: () => this.following || this.landing,
            onSettle: () => { this.landing = false; },
            onYield: () => { this.landing = false; this.trackEnd(); },
            native: CSS.supports('-webkit-touch-callout', 'none'),
        });
        scroller.addEventListener('scroll', this.onScroll, { passive: true });
        scroller.addEventListener('wheel', this.onWheel, { passive: true });
        list.addEventListener('click', this.onClick);
        this.unsubscribe = subscribeDirectorySessionMessages(store, sessionId, (change) => {
            if (change.reset || change.messagesChanged) this.structureDirty = true;
            for (const id of change.partMessageIDs) this.dirty.add(id);
            this.schedule();
        });
        this.schedule();
    }

    dispose(): void {
        this.unsubscribe?.();
        this.unsubscribe = null;
        this.cancelFrame?.();
        this.cancelFrame = null;
        this.glide.dispose();
        this.scroller.removeEventListener('scroll', this.onScroll);
        this.scroller.removeEventListener('wheel', this.onWheel);
        this.list.removeEventListener('click', this.onClick);
        for (const row of this.rows.values()) row.dispose();
        this.rows.clear();
        this.list.textContent = '';
    }

    contentChanged(kind: 'text' | 'rows'): void {
        this.grew = true;
        if (kind === 'text') this.textGrew = true;
        if (!this.rendering) this.schedule();
    }

    private schedule(): void {
        if (this.cancelFrame) return;
        this.cancelFrame = onEachFrame(() => {
            this.cancelFrame = null;
            this.rendering = true;
            try {
                this.render();
            } finally {
                this.rendering = false;
            }
            return false;
        });
    }

    private render(): void {
        this.stats.frames += 1;
        streamPerfCount('ui.message_list.engine_frame');
        const state = this.store.getState();
        const messages = state.message[this.sessionId] ?? [];
        if (this.structureDirty) {
            this.structureDirty = false;
            this.reconcile(messages, state.part);
        } else if (this.dirty.size > 0) {
            for (const id of this.dirty) {
                const row = this.rows.get(id);
                const message = row ? messages.find((candidate) => candidate.id === id) : undefined;
                if (row && message) row.update(message, state.part[id]);
            }
        }
        this.dirty.clear();
        if (this.grew) {
            this.grew = false;
            this.followEnd(!this.textGrew);
            this.textGrew = false;
        }
    }

    private reconcile(messages: Message[], parts: Record<string, Part[]>): void {
        const seen = new Set<string>();
        let cursor: Element | null = this.list.firstElementChild;
        let turnId = '';
        for (const message of messages) {
            if (!isRenderedRole(message)) continue;
            if (message.role === 'user') turnId = message.id;
            seen.add(message.id);
            let row = this.rows.get(message.id);
            if (!row) {
                row = message.role === 'user' ? new UserRowView(message) : new MessageRowView(this, message, turnId || message.id);
                this.rows.set(message.id, row);
                this.grew = true;
            }
            row.update(message, parts[message.id]);
            if (row.element !== cursor) {
                this.list.insertBefore(row.element, cursor);
            } else {
                cursor = cursor.nextElementSibling;
            }
        }
        for (const [id, row] of this.rows) {
            if (seen.has(id)) continue;
            row.dispose();
            row.element.remove();
            this.rows.delete(id);
        }
    }

    private endOffset(): number {
        return Math.max(0, this.scroller.scrollHeight - this.scroller.clientHeight);
    }

    private trackEnd(): void {
        const distance = this.endOffset() - this.scroller.scrollTop;
        if (distance <= END_BAND_PX) this.following = true;
    }

    private followEnd(jump: boolean): void {
        if (!this.following) return;
        const instant = jump || this.firstPaint || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        this.firstPaint = false;
        const end = this.endOffset();
        const stop = this.replyStop();
        const resolved = stop ? resolveFollowStop(end, stop, this.scroller.clientHeight - this.footerHeight()) : { target: end, hold: false };
        if (resolved.hold) {
            this.following = false;
            this.landing = true;
            this.stoppedReply = stop?.reply ?? null;
        }
        this.glide.aim(resolved.target, end, instant && !resolved.hold);
    }

    private footerHeight(): number {
        return this.list.nextElementSibling instanceof HTMLElement ? this.list.nextElementSibling.offsetHeight : 0;
    }

    private replyStop(): { limit: number; bottom: number; reply: Element } | null {
        const replies = this.list.querySelectorAll('[data-streaming-reply]');
        const reply = replies.item(replies.length - 1);
        if (!reply || reply === this.stoppedReply) return null;
        const box = reply.getBoundingClientRect();
        const origin = this.scroller.getBoundingClientRect().top - this.scroller.scrollTop;
        return { limit: box.top - origin - REPLY_STOP_GAP_PX, bottom: box.bottom - origin, reply };
    }

    private handleAction(event: MouseEvent): void {
        const target = event.target instanceof Element ? event.target.closest('[data-engine-action]') : null;
        if (!target) return;
        if (target.getAttribute('data-engine-action') === 'copy-code') {
            const source = target.closest('[data-oc-code-source]')?.getAttribute('data-oc-code-source');
            if (source) void copyTextToClipboard(source);
        }
    }
}
