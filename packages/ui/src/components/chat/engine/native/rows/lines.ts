import type { Part } from '@/lib/opencode/model';
import { answerPreview } from '../../../lib/turns/answerPreview';
import type { TurnRecord } from '../../../lib/turns/types';
import { formatTimestampForDisplay } from '../../../message/timeFormat';
import { NAME_SLOT, readWake } from '../../../message/wake';
import { activityDescription, type ActivityDescription, type ActivityKind } from '../../../components/activityDescription';
import { el, iconElement } from '../dom';
import type { NativeContext } from '../types';
import { FoldLineView } from './foldLine';

const LINE_LOOK = { wake: { icon: 'notification-3' }, reply: { icon: 'message-2' } } as const;

const GROUP_ICON = {
    edit: 'group-edit',
    run: 'group-run',
    explore: 'group-explore',
    other: 'group-other',
} as const satisfies Record<ActivityKind, string>;

const MINUS = '−';

const wakeTitleNodes = (title: string, name: string): Node[] => {
    const [before, after] = title.split(NAME_SLOT);
    if (after === undefined) return [document.createTextNode(title)];
    const bdi = el('bdi');
    bdi.style.color = 'var(--tools-title)';
    bdi.textContent = name;
    return [document.createTextNode(before), bdi, document.createTextNode(after)];
};

const diffCountElement = (added: number, removed: number): HTMLSpanElement => {
    const box = el('span', 'inline-flex shrink-0 items-baseline gap-1 whitespace-nowrap tabular-nums');
    const plus = el('span', 'text-[var(--status-success)]');
    plus.append(document.createTextNode('+'), document.createTextNode(String(added)));
    const minus = el('span', 'text-[var(--status-error)]');
    minus.append(document.createTextNode(MINUS), document.createTextNode(String(removed)));
    box.append(plus, document.createTextNode(' '), minus);
    return box;
};

export const activityDescriptionNodes = (description: ActivityDescription, context: NativeContext): Node[] => {
    const { t } = context.i18n;
    const { files, countsComplete, labels, summary } = description;
    const nodes: Node[] = [];
    if (files > 0) {
        const changed = el('span', 'flex shrink-0 items-center gap-1 text-[var(--tools-title)]');
        changed.textContent = t(files === 1 ? 'chat.liveActivity.changedFile' : 'chat.liveActivity.changedFiles', { count: files });
        if (countsComplete && (summary.additions > 0 || summary.deletions > 0)) changed.appendChild(diffCountElement(summary.additions, summary.deletions));
        nodes.push(changed);
    }
    const rest = el('span', 'min-w-0 truncate', { title: labels.join(' · ') });
    if (files === 0 && labels.length > 0) {
        const first = el('span', 'text-[var(--tools-title)]');
        first.textContent = labels[0];
        rest.appendChild(first);
    } else if (files === 0) {
        rest.appendChild(el('span', 'text-[var(--tools-title)]'));
    }
    for (const label of files > 0 ? labels : labels.slice(1)) rest.appendChild(document.createTextNode(` · ${label}`));
    nodes.push(rest);
    return nodes;
};

export type TurnLineInput = { turn: TurnRecord; wake: boolean; open: boolean; unread: boolean; onToggle: () => void };

export class TurnLineView {
    readonly element: HTMLElement;
    private readonly line: FoldLineView;
    private signature = '';

    constructor(input: TurnLineInput, context: NativeContext) {
        this.line = new FoldLineView(input.onToggle);
        this.element = el('div');
        this.update(input, context);
    }

    update(input: TurnLineInput, context: NativeContext): void {
        this.line.setOnToggle(input.onToggle);
        const { t } = context.i18n;
        const timeFormat = context.settings?.timeFormatPreference ?? 'auto';
        const signature = [input.turn.turnId, input.wake, input.open, input.unread, timeFormat, context.i18n.locale].join('\u0000');
        if (signature === this.signature && this.turn === input.turn) return;
        this.signature = signature;
        this.turn = input.turn;
        const preview = answerPreview(input.turn);
        const cause = input.wake ? readWake(input.turn.userMessage.info, t) : undefined;
        const text = preview.text || t('chat.exchange.noAnswer');
        this.line.sync({ icon: cause?.icon ?? LINE_LOOK[input.wake ? 'wake' : 'reply'].icon, failed: Boolean(preview.failed || cause?.failed), open: input.open });
        const content: Node[] = [];
        if (input.wake) {
            const title = el('span', 'max-w-[45%] shrink-0 truncate', { title: cause?.title.replace(NAME_SLOT, () => cause.name) });
            title.append(...(cause ? wakeTitleNodes(cause.title, cause.name) : [document.createTextNode(t('chat.exchange.wake'))]));
            content.push(title, iconElement('arrow-right', 'size-3 shrink-0 text-[var(--tools-icon)]'));
        }
        const body = el('span', input.unread ? 'oc-ui-start-align min-w-0 flex-1 truncate text-foreground' : 'oc-ui-start-align min-w-0 flex-1 truncate', {
            dir: 'auto',
            title: preview.at === undefined ? text : `${formatTimestampForDisplay(preview.at, timeFormat)}\n${text}`,
        });
        body.appendChild(document.createTextNode(text));
        if (input.unread) {
            const hint = el('span', 'sr-only');
            hint.append(document.createTextNode(' '), document.createTextNode(t('chat.exchange.unread')));
            body.appendChild(hint);
        }
        content.push(body);
        this.line.replaceContent(...content);
        const anchored = input.wake && !input.open;
        if (anchored === this.anchored && this.element.firstChild) return;
        this.anchored = anchored;
        if (anchored) {
            const section = el('section', undefined, { id: `turn-${input.turn.turnId}`, 'data-turn-id': input.turn.turnId, 'data-scroll-spy-id': input.turn.turnId });
            section.appendChild(this.line.element);
            this.element.replaceChildren(section);
        } else {
            this.element.replaceChildren(this.line.element);
        }
    }

    private turn: TurnRecord | null = null;
    private anchored = false;

    dispose(): void {
        this.line.dispose();
    }
}

export type GroupLineInput = { turn: TurnRecord; parts: readonly Part[]; open: boolean; onToggle: () => void };

export class GroupLineView {
    readonly element: HTMLDivElement;
    private readonly line: FoldLineView;
    private signature = '';

    constructor(input: GroupLineInput, context: NativeContext) {
        this.line = new FoldLineView(input.onToggle);
        this.element = this.line.element;
        this.update(input, context);
    }

    update(input: GroupLineInput, context: NativeContext): void {
        this.line.setOnToggle(input.onToggle);
        const ids = new Set(input.parts.map((part) => part.id));
        const messages = input.turn.assistantMessages.flatMap((message) => {
            const own = message.parts.filter((part) => ids.has(part.id));
            return own.length > 0 ? [{ info: message.info, parts: own }] : [];
        });
        const description = activityDescription(messages, input.parts, context.i18n.t);
        const signature = JSON.stringify([context.i18n.locale, description.kind, description.files, description.countsComplete, description.labels, description.summary.additions, description.summary.deletions, input.open]);
        if (signature === this.signature) return;
        this.signature = signature;
        this.line.sync({ icon: GROUP_ICON[description.kind], failed: false, open: input.open });
        this.line.replaceContent(...activityDescriptionNodes(description, context));
    }

    dispose(): void {
        this.line.dispose();
    }
}

export type GroupMoreInput = { hidden: number; open: boolean; onToggle: () => void };

export class GroupMoreView {
    readonly element: HTMLDivElement;
    private readonly line: FoldLineView;
    private readonly label: HTMLSpanElement;

    constructor(input: GroupMoreInput, context: NativeContext) {
        this.line = new FoldLineView(input.onToggle);
        this.element = this.line.element;
        this.label = el('span', 'min-w-0 truncate');
        this.line.append(this.label);
        this.update(input, context);
    }

    update(input: GroupMoreInput, context: NativeContext): void {
        this.line.setOnToggle(input.onToggle);
        this.line.sync({ icon: 'more', failed: false, open: input.open });
        const { t } = context.i18n;
        const text = input.open ? t('chat.activityGroup.showLess') : t('chat.activityGroup.showEarlier', { count: input.hidden });
        if (this.label.textContent !== text) this.label.textContent = text;
    }

    dispose(): void {
        this.line.dispose();
    }
}

export type EarlierLinesInput = { count: number; open: boolean; onToggle: () => void };

export class EarlierLinesView {
    readonly element: HTMLDivElement;
    private readonly line: FoldLineView;
    private readonly label: HTMLSpanElement;

    constructor(input: EarlierLinesInput, context: NativeContext) {
        this.line = new FoldLineView(input.onToggle);
        this.element = this.line.element;
        this.label = el('span', 'min-w-0 truncate');
        this.line.append(this.label);
        this.update(input, context);
    }

    update(input: EarlierLinesInput, context: NativeContext): void {
        this.line.setOnToggle(input.onToggle);
        this.line.sync({ icon: 'chat-history', failed: false, open: input.open });
        const text = context.i18n.t('chat.exchange.earlier', { count: input.count });
        if (this.label.textContent !== text) this.label.textContent = text;
    }

    dispose(): void {
        this.line.dispose();
    }
}
