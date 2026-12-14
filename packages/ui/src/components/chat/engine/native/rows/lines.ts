import type { Part } from '@/lib/opencode/model';
import { readSubagentRun } from '@/lib/opencode/subagent-run';
import { subagentTaskLabel } from '@/lib/sessionDisplayTitle';
import { answerPreview } from '../../../lib/turns/answerPreview';
import type { TurnRecord } from '../../../lib/turns/types';
import { formatTimestampForDisplay } from '../../../message/timeFormat';
import { NAME_SLOT, readWake } from '../../../message/wake';
import { activityDescription, type ActivityDescription, type ActivityKind, type ActivityPhrase } from '../../../components/activityDescription';
import { el, iconElement } from '../dom';
import type { NativeContext } from '../types';
import { cn } from '@/lib/utils';
import { TOOL_ROW_DESCRIPTION_CLASS } from '../../../message/parts/toolRow/toolRowStyles';
import { dispatchRowExpand } from '../../../lib/scroll/timelineScrollIntent';
import { FoldLineView } from './foldLine';
import { countIn } from './foldLabel';
import type { FoldClauseDom, FoldLabelDom } from './foldLabelMotion';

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

const DIFF_FRAME = `+${MINUS}`;

const diffClause = (added: number, removed: number): FoldClauseDom => {
    const box = el('span', 'inline-flex shrink-0 items-baseline gap-1 whitespace-nowrap tabular-nums');
    const addedText = document.createTextNode(String(added));
    const removedText = document.createTextNode(String(removed));
    const plus = el('span', 'text-[var(--status-success)]');
    plus.append(document.createTextNode('+'), addedText);
    const minus = el('span', 'text-[var(--status-error)]');
    minus.append(document.createTextNode(MINUS), removedText);
    box.append(plus, document.createTextNode(' '), minus);
    const counts = [{ prefix: '', value: added, suffix: '' }, { prefix: '', value: removed, suffix: '' }];
    return { clause: { id: 'diff', lead: '', text: `+${added} ${MINUS}${removed}`, frame: DIFF_FRAME, counts }, lead: null, body: box, counts: [addedText, removedText] };
};

export const textClause = (id: string, lead: Text | null, body: Text, template: string, count: number | null): FoldClauseDom => {
    const text = body.data;
    const found = count === null ? null : countIn(template, text, count);
    return {
        clause: { id, lead: lead?.data ?? '', text, frame: '', counts: found ? [found] : [] },
        lead,
        body,
        counts: found ? [body] : [],
    };
};

const phraseClause = (phrase: ActivityPhrase, lead: Text | null, t: NativeContext['i18n']['t']): FoldClauseDom => (
    textClause(phrase.id, lead, document.createTextNode(phrase.text), t(phrase.key), phrase.count)
);

export const activityLabel = (description: ActivityDescription, context: NativeContext): FoldLabelDom => {
    const { t } = context.i18n;
    const { files, countsComplete, phrases, summary } = description;
    const nodes: Node[] = [];
    const clauses: FoldClauseDom[] = [];
    if (files > 0) {
        const changed = el('span', 'flex shrink-0 items-center gap-1 text-[var(--tools-title)]');
        const key = files === 1 ? 'chat.liveActivity.changedFile' : 'chat.liveActivity.changedFiles';
        const filesText = textClause('files', null, document.createTextNode(t(key, { count: files })), t(key), files);
        changed.appendChild(filesText.body);
        clauses.push({ ...filesText, body: changed });
        if (countsComplete && (summary.additions > 0 || summary.deletions > 0)) {
            const diff = diffClause(summary.additions, summary.deletions);
            changed.appendChild(diff.body);
            clauses.push(diff);
        }
        nodes.push(changed);
    }
    const rest = el('span', 'min-w-0 truncate', { title: phrases.map((phrase) => phrase.text).join(' · ') });
    if (files === 0 && phrases.length > 0) {
        const first = el('span', 'text-[var(--tools-title)]');
        const clause = phraseClause(phrases[0], null, t);
        first.appendChild(clause.body);
        rest.appendChild(first);
        clauses.push(clause);
    } else if (files === 0) {
        rest.appendChild(el('span', 'text-[var(--tools-title)]'));
    }
    for (const phrase of files > 0 ? phrases : phrases.slice(1)) {
        const clause = phraseClause(phrase, document.createTextNode(' · '), t);
        rest.append(...(clause.lead ? [clause.lead, clause.body] : [clause.body]));
        clauses.push(clause);
    }
    nodes.push(rest);
    return { nodes, clauses };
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
        const { t, locale } = context.i18n;
        const timeFormat = context.settings?.timeFormatPreference ?? 'auto';
        const run = input.wake ? readSubagentRun(input.turn.userMessage.info) : undefined;
        const childAgent = run && !run.agent ? context.notices?.session(run.childSessionID)?.agent : undefined;
        const signature = [input.turn.turnId, input.wake, input.open, input.unread, timeFormat, locale, childAgent ?? ''].join('\u0000');
        if (signature === this.signature && this.turn === input.turn) return;
        this.signature = signature;
        this.turn = input.turn;
        const preview = answerPreview(input.turn);
        const rawCause = input.wake ? readWake(input.turn.userMessage.info, t, locale) : undefined;
        const cause = rawCause && run && childAgent
            ? { ...rawCause, name: subagentTaskLabel(childAgent, run.description, { locale, t }) }
            : rawCause;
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

type GroupMoreInput = { hidden: number; open: boolean; onToggle: () => void };

export type GroupLineInput = { turn: TurnRecord; parts: readonly Part[]; open: boolean; onToggle: () => void; more: GroupMoreInput | null };

const GROUP_MORE_CLASS = cn('shrink-0 whitespace-nowrap rounded-md py-1.5 sm:py-1 px-1 opacity-60 hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none', TOOL_ROW_DESCRIPTION_CLASS);

export class GroupLineView {
    readonly element: HTMLDivElement;
    private readonly line: FoldLineView;
    private readonly more: HTMLButtonElement;
    private moreInput: GroupMoreInput | null = null;
    private signature = '';
    private locale = '';

    constructor(input: GroupLineInput, context: NativeContext) {
        this.line = new FoldLineView(input.onToggle);
        this.element = this.line.element;
        this.more = el('button', GROUP_MORE_CLASS, { type: 'button' });
        this.more.style.color = 'var(--tools-description)';
        this.more.addEventListener('click', this.handleMore);
        this.update(input, context);
    }

    update(input: GroupLineInput, context: NativeContext): void {
        this.line.setOnToggle(input.onToggle);
        this.moreInput = input.more;
        this.line.setTrailing(input.more ? this.more : null);
        if (input.more) {
            const { t } = context.i18n;
            const text = input.more.open ? t('chat.activityGroup.showLess') : t('chat.activityGroup.showEarlier', { count: input.more.hidden });
            if (this.more.textContent !== text) this.more.textContent = text;
        }
        const ids = new Set(input.parts.map((part) => part.id));
        const messages = input.turn.assistantMessages.flatMap((message) => {
            const own = message.parts.filter((part) => ids.has(part.id));
            return own.length > 0 ? [{ info: message.info, parts: own }] : [];
        });
        const description = activityDescription(messages, input.parts, context.i18n.t);
        const signature = JSON.stringify([context.i18n.locale, description.kind, description.files, description.countsComplete, description.phrases.map((phrase) => phrase.text), description.summary.additions, description.summary.deletions, input.open]);
        if (signature === this.signature) return;
        const animate = this.locale === context.i18n.locale;
        this.signature = signature;
        this.locale = context.i18n.locale;
        this.line.sync({ icon: GROUP_ICON[description.kind], failed: false, open: input.open });
        this.line.showLabel(activityLabel(description, context), animate);
    }

    private readonly handleMore = (): void => {
        if (!this.moreInput) return;
        if (!this.moreInput.open) dispatchRowExpand(this.more);
        this.moreInput.onToggle();
    };

    dispose(): void {
        this.more.removeEventListener('click', this.handleMore);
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
