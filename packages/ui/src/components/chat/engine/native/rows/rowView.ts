import React from 'react';

import type { TimelineRowContextValue } from '../../../timeline/timelineRowContext';
import type { RenderEntry, RenderRow } from '../../../timeline/types';
import { el, syncClass } from '../dom';
import type { IslandHandle } from '../islandHub';
import type { NativeContext } from '../types';
import { EarlierLinesView, GroupLineView, TurnLineView } from './lines';
import { TurnRowContent, UngroupedRowContent, type TurnKindRow } from './RowContentIsland';

const INDENT_PX = 20;
const LINE_OFFSET_PX = 8;

const nestedRow = (depth: number) => {
    const outer = el('div', 'relative w-full');
    if (depth > 0) {
        const overlay = el('div', 'pointer-events-none absolute inset-0', { 'aria-hidden': 'true' });
        const column = el('div', 'chat-message-column h-full');
        const lines = el('div', 'relative h-full');
        for (let level = 0; level < depth; level += 1) {
            const line = el('span', 'absolute inset-y-0 w-px');
            line.style.insetInlineStart = `${level * INDENT_PX + LINE_OFFSET_PX}px`;
            line.style.backgroundColor = 'var(--tools-border)';
            lines.appendChild(line);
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
    | { kind: 'island'; island: IslandHandle };

const contentKind = (row: RenderRow, entry: RenderEntry): Content['kind'] => {
    if (row.kind === 'ungrouped' || entry.kind === 'ungrouped') return 'island';
    if (row.kind === 'turn-line') return 'line';
    if (row.kind === 'turn-group') return 'group';
    if (row.kind === 'earlier-lines') return 'earlier';
    return 'island';
};

export class RowView {
    private depth = -1;
    private inner: HTMLDivElement | null = null;
    private wrapper: HTMLDivElement | null = null;
    private content: Content | null = null;
    private contentHost: HTMLElement | null = null;

    constructor(private readonly element: HTMLElement, private row: RenderRow, private env: TimelineRowContextValue, private context: NativeContext) {
        this.render(this.entry());
    }

    update(row: RenderRow, env: TimelineRowContextValue, context: NativeContext): void {
        this.row = row;
        this.env = env;
        this.context = context;
        this.render(this.entry());
    }

    refreshLive(): void {
        if (this.isLive()) this.render(this.entry());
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
        const kind = contentKind(row, entry);
        if (row.kind === 'ungrouped' || entry.kind === 'ungrouped') {
            this.ensureShell(0, false);
            if (entry.kind !== 'ungrouped') {
                this.clearContent();
                return;
            }
            this.renderIsland(React.createElement(UngroupedRowContent, { entry, env: this.env, live: this.isLive() }));
            return;
        }
        const turnRow: TurnKindRow = row;
        this.ensureShell(turnRow.depth, turnRow.kind !== 'turn-head');
        if (this.wrapper) {
            syncClass(this.wrapper, turnRow.gapBelow ? 'relative w-full pb-2' : 'relative w-full');
            this.wrapper.setAttribute('data-turn-row', entry.turn.turnId);
            this.wrapper.setAttribute('data-row-key', turnRow.key);
        }
        const toggleRow = () => this.env.onToggleTurnActivity(turnRow.key);
        if (kind === 'line' && turnRow.kind === 'turn-line') {
            const input = { turn: entry.turn, wake: turnRow.wake, open: turnRow.open, unread: turnRow.unread, onToggle: toggleRow };
            if (this.content?.kind === 'line') this.content.view.update(input, this.context);
            else this.setContent({ kind: 'line', view: new TurnLineView(input, this.context) });
            return;
        }
        if (kind === 'group' && turnRow.kind === 'turn-group') {
            const input = { turn: entry.turn, parts: turnRow.parts, open: turnRow.open, onToggle: toggleRow };
            if (this.content?.kind === 'group') this.content.view.update(input, this.context);
            else this.setContent({ kind: 'group', view: new GroupLineView(input, this.context) });
            return;
        }
        if (kind === 'earlier' && turnRow.kind === 'earlier-lines') {
            const input = { count: turnRow.hiddenTurnIds.length, open: turnRow.open, onToggle: toggleRow };
            if (this.content?.kind === 'earlier') this.content.view.update(input, this.context);
            else this.setContent({ kind: 'earlier', view: new EarlierLinesView(input, this.context) });
            return;
        }
        this.renderIsland(React.createElement(TurnRowContent, { row: turnRow, entry, env: this.env, live: this.isLive() }));
    }

    private renderIsland(element: React.ReactElement): void {
        const target = this.target();
        if (this.content?.kind === 'island' && this.contentHost === target) {
            this.content.island.update(element);
            return;
        }
        this.clearContent();
        this.contentHost = target;
        this.content = { kind: 'island', island: this.context.islands.mount(target, element) };
    }

    private setContent(content: Exclude<Content, { kind: 'island' }>): void {
        this.clearContent();
        this.content = content;
        this.contentHost = content.view.element;
        this.target().appendChild(content.view.element);
    }

    private clearContent(): void {
        const content = this.content;
        if (content?.kind === 'island') content.island.dispose();
        else if (content) {
            content.view.dispose();
            content.view.element.remove();
        }
        this.content = null;
        this.contentHost = null;
    }

    private target(): HTMLElement {
        return this.wrapper ?? this.inner ?? this.element;
    }

    private ensureShell(depth: number, wrapped: boolean): void {
        if (depth === this.depth && wrapped === (this.wrapper !== null)) return;
        const native = this.content && this.content.kind !== 'island' ? this.content.view.element : null;
        if (this.content?.kind === 'island') this.clearContent();
        const { outer, inner } = nestedRow(depth);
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
