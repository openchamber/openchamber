import type { ChatMessageEntry } from '../../../lib/turns/types';
import type { TimelineRowContextValue } from '../../../timeline/timelineRowContext';
import type { RenderEntry, RenderRow } from '../../../timeline/types';
import { turnMessageState } from '../../../timeline/turnMessageRows';
import { el, syncAttribute, syncClass } from '../dom';
import type { NativeContext, NativeView } from '../types';
import { createNativeAssistantMessage, type AssistantMessageInput } from '../assistant/assistantMessage';
import { assistantRowInput } from '../assistant/assistantRowInput';
import { createNativeUserMessage, type NativeUserMessage } from '../user/userMessage';
import { groupAllKey } from '../../../lib/turns/timelineRows';
import { EarlierLinesView, GroupLineView, TurnLineView } from './lines';
import { TimelineNoticeView, isNoticeEntry } from './timelineNotice';
import { TurnFoldView } from './turnFold';
import { TurnItemView } from './turnItem';

const INDENT_PX = 20;
const LINE_OFFSET_PX = 8;

const nestedRow = (depth: number, onLineClick: (level: number) => void) => {
    const outer = el('div', 'relative w-full');
    if (depth > 0) {
        const overlay = el('div', 'pointer-events-none absolute inset-0 z-10', { 'aria-hidden': 'true' });
        const column = el('div', 'chat-message-column h-full');
        const lines = el('div', 'relative h-full');
        for (let level = 0; level < depth; level += 1) {
            const target = el('span', 'pointer-events-auto absolute inset-y-0 cursor-pointer');
            target.style.insetInlineStart = `${level * INDENT_PX + LINE_OFFSET_PX - 6}px`;
            target.style.width = '12px';
            target.addEventListener('click', (event) => {
                event.stopPropagation();
                onLineClick(level);
            });
            const line = el('span', 'absolute inset-y-0 w-px');
            line.style.insetInlineStart = '6px';
            line.style.backgroundColor = 'var(--tools-border)';
            target.appendChild(line);
            lines.appendChild(target);
        }
        column.appendChild(lines);
        overlay.appendChild(column);
        outer.appendChild(overlay);
    }
    const inner = el('div');
    inner.style.setProperty('--chat-row-indent', `${depth * INDENT_PX}px`);
    outer.appendChild(inner);
    return { outer, inner };
};

type Content =
    | { kind: 'line'; view: TurnLineView }
    | { kind: 'group'; view: GroupLineView }
    | { kind: 'earlier'; view: EarlierLinesView }
    | { kind: 'head'; view: TurnItemView }
    | { kind: 'assistant'; view: NativeView<AssistantMessageInput> }
    | { kind: 'user'; view: NativeUserMessage }
    | { kind: 'fold'; view: TurnFoldView }
    | { kind: 'notice'; view: TimelineNoticeView };

export class RowView {
    private depth = -1;
    private inner: HTMLDivElement | null = null;
    private wrapper: HTMLDivElement | null = null;
    private content: Content | null = null;
    private lastLiveKey: string | null = null;
    private lastLiveMessage: ChatMessageEntry | null = null;
    private lastLiveParts: ChatMessageEntry['parts'] | null = null;
    private lastLiveActiveId: string | null = null;
    private lastLivePhase: TimelineRowContextValue['activeStreamingPhase'] = null;

    constructor(private readonly element: HTMLElement, private row: RenderRow, private env: TimelineRowContextValue, private context: NativeContext) {
        this.render(this.entry());
    }

    update(row: RenderRow, env: TimelineRowContextValue, context: NativeContext): void {
        this.row = row;
        this.env = env;
        this.context = context;
        this.lastLiveKey = null;
        this.render(this.entry());
    }

    refreshLive(): boolean {
        if (!this.isLive()) return false;
        const { row } = this;
        if (row.kind === 'turn-head' || row.kind === 'turn-line' || row.kind === 'earlier-lines') return false;
        const entry = this.entry();
        if (row.kind === 'turn-message' && entry.kind === 'turn') {
            const activeId = this.env.activeStreamingMessageId;
            const phase = this.env.activeStreamingPhase;
            const message = turnMessageState(entry.turn, activeId).assistantById.get(row.messageId) ?? null;
            if (
                this.lastLiveKey === row.key
                && message === this.lastLiveMessage
                && (message?.parts ?? null) === this.lastLiveParts
                && activeId === this.lastLiveActiveId
                && phase === this.lastLivePhase
            ) {
                return false;
            }
            this.lastLiveKey = row.key;
            this.lastLiveMessage = message;
            this.lastLiveParts = message?.parts ?? null;
            this.lastLiveActiveId = activeId;
            this.lastLivePhase = phase;
        }
        this.render(entry);
        return true;
    }

    private isLive(): boolean {
        return this.env.streamingTailKey === this.row.entry.key;
    }

    private entry(): RenderEntry {
        if (!this.isLive()) return this.row.entry;
        const live = this.env.liveTail.get();
        return live?.key === this.row.entry.key ? live : this.row.entry;
    }

    private render(entry: RenderEntry): void {
        const { row } = this;
        const live = this.isLive();
        if (entry.kind === 'ungrouped') {
            this.ensureShell(-1, false);
            this.renderMessage(entry.message, assistantRowInput(row, entry, this.env, live), entry.isFirstRow);
            return;
        }
        if (row.kind === 'ungrouped') {
            this.clearContent();
            return;
        }
        this.ensureShell(row.depth, row.kind !== 'turn-head');
        if (this.wrapper) {
            syncClass(this.wrapper, row.gapBelow ? 'relative w-full pb-2' : 'relative w-full');
            syncAttribute(this.wrapper, 'data-turn-row', entry.turn.turnId);
            syncAttribute(this.wrapper, 'data-row-key', row.key);
        }
        const toggleRow = () => this.env.onToggleTurnActivity(row.key);
        if (row.kind === 'turn-message') {
            const assistant = assistantRowInput(row, entry, this.env, live);
            const message = assistant?.message ?? turnMessageState(entry.turn, live ? this.env.activeStreamingMessageId : null).assistantById.get(row.messageId);
            if (message) this.renderMessage(message, assistant);
            else this.clearContent();
            return;
        }
        if (row.kind === 'turn-line') {
            const input = { turn: entry.turn, wake: row.wake, open: row.open, unread: row.unread, onToggle: toggleRow };
            if (this.content?.kind === 'line') this.content.view.update(input, this.context);
            else this.setContent({ kind: 'line', view: new TurnLineView(input, this.context) });
            return;
        }
        if (row.kind === 'turn-group') {
            const { more } = row;
            const input = {
                turn: entry.turn,
                parts: row.parts,
                open: row.open,
                onToggle: () => this.env.onToggleTurnActivity(row.key, { open: !row.open }),
                more: more ? { ...more, onToggle: () => this.env.onToggleTurnActivity(groupAllKey(row.key), { open: !more.open }) } : null,
            };
            if (this.content?.kind === 'group') this.content.view.update(input, this.context);
            else this.setContent({ kind: 'group', view: new GroupLineView(input, this.context) });
            return;
        }
        if (row.kind === 'earlier-lines') {
            const input = { count: row.hiddenTurnIds.length, open: row.open, onToggle: toggleRow };
            if (this.content?.kind === 'earlier') this.content.view.update(input, this.context);
            else this.setContent({ kind: 'earlier', view: new EarlierLinesView(input, this.context) });
            return;
        }
        if (row.kind === 'turn-head') {
            const input = {
                turn: entry.turn,
                gapBelow: row.gapBelow,
                sessionPrompt: row.sessionPrompt,
                animateUserOnMount: this.env.shouldAnimateUserMessage,
                onUserAnimationConsumed: this.env.onUserAnimationConsumed,
            };
            if (this.content?.kind === 'head') this.content.view.update(input, this.context);
            else this.setContent({ kind: 'head', view: new TurnItemView(input, this.context) });
            return;
        }
        if (row.kind === 'turn-fold') {
            const { turn } = entry;
            const input = {
                turn, expanded: this.env.turnExpansion.get(turn.turnId) === true, hiddenItems: row.hiddenItems, live: row.live === true,
                onToggle: (event: MouseEvent) => this.env.onToggleTurnActivity(turn.turnId, event.altKey ? { deep: true } : undefined),
            };
            if (this.content?.kind === 'fold') this.content.view.update(input, this.context);
            else this.setContent({ kind: 'fold', view: new TurnFoldView(input, this.context) });
            return;
        }
    }

    private renderMessage(message: ChatMessageEntry, assistant?: AssistantMessageInput, isFirstRow?: boolean): void {
        if (assistant) {
            if (this.content?.kind === 'assistant') this.content.view.update(assistant, this.context);
            else this.setContent({ kind: 'assistant', view: createNativeAssistantMessage(assistant, this.context) });
            return;
        }
        if (message.info.role === 'user') {
            const input = { message, animateUserOnMount: this.env.shouldAnimateUserMessage(message), onUserAnimationConsumed: this.env.onUserAnimationConsumed };
            if (this.content?.kind === 'user') {
                const { view } = this.content;
                view.update(input, this.context);
                if (view.hidden) view.element.remove();
                else if (view.element.parentNode !== this.target()) this.target().append(view.element);
            } else this.setContent({ kind: 'user', view: createNativeUserMessage(input, this.context) });
            return;
        }
        if (!isNoticeEntry(message)) {
            this.clearContent();
            return;
        }
        const input = { message, isFirstRow };
        if (this.content?.kind === 'notice') {
            const { view } = this.content;
            view.update(input, this.context);
            if (!view.visible) view.element.remove();
            else if (view.element.parentNode !== this.target()) this.target().append(view.element);
        } else this.setContent({ kind: 'notice', view: new TimelineNoticeView(input, this.context) });
    }

    private setContent(content: Content): void {
        this.clearContent();
        this.content = content;
        if (this.contentElement(content)) this.target().appendChild(content.view.element);
    }

    private contentElement(content: Content): HTMLElement | null {
        if (content.kind === 'user' && content.view.hidden) return null;
        if (content.kind === 'notice' && !content.view.visible) return null;
        return content.view.element;
    }

    private clearContent(): void {
        const content = this.content;
        if (content) {
            content.view.dispose();
            content.view.element.remove();
        }
        this.content = null;
    }

    private target(): HTMLElement {
        return this.wrapper ?? this.inner ?? this.element;
    }

    private ensureShell(depth: number, wrapped: boolean): void {
        if (depth === this.depth && wrapped === (this.wrapper !== null) && (depth < 0 || this.inner)) return;
        const content = this.content;
        const native = content ? this.contentElement(content) : null;
        if (depth < 0) {
            this.depth = depth;
            this.inner = null;
            this.wrapper = null;
            this.element.replaceChildren(...(native ? [native] : []));
            return;
        }
        const { outer, inner } = nestedRow(depth, (level) => {
            if (this.row.kind === 'ungrouped') return;
            const key = this.row.lineKeys?.[level];
            if (key) this.env.onToggleTurnActivity(key, { open: false });
        });
        this.depth = depth;
        this.inner = inner;
        this.wrapper = wrapped ? el('div', 'relative w-full') : null;
        if (this.wrapper) inner.appendChild(this.wrapper);
        if (native) this.target().appendChild(native);
        this.element.replaceChildren(outer);
    }

    dispose(): void {
        this.clearContent();
        this.element.replaceChildren();
    }
}
