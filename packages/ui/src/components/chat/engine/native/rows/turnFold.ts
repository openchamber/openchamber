import { shallow } from 'zustand/shallow';
import { createShimmerSlot } from '@/components/ui/shimmer';
import { isSessionNoticePart } from '@/lib/opencode/session-notices';
import { isActivityDescribed, activityDescription } from '../../../components/activityDescription';
import type { TurnRecord } from '../../../lib/turns/types';
import { shownPageIdsOf } from '../assistant/assistantRowInput';
import { el, syncAttribute } from '../dom';
import type { NativeContext } from '../types';
import { FOLD_TITLE_CLASS, FoldLineView } from './foldLine';
import type { FoldClauseDom, FoldLabelDom } from './foldLabelMotion';
import { activityLabel, textClause } from './lines';

const titleClause = (id: string, text: string): FoldClauseDom & { readonly body: HTMLElement } => {
    const label = el('span', `shrink-0 ${FOLD_TITLE_CLASS}`);
    label.textContent = text;
    return { clause: { id, lead: '', text, frame: '', counts: [] }, lead: null, body: label, counts: [] };
};

const single = (clause: FoldClauseDom): FoldLabelDom => ({ nodes: [clause.body], clauses: [clause] });

export type TurnFoldInput = {
    turn: TurnRecord;
    expanded: boolean;
    hiddenItems: number | undefined;
    live: boolean;
    onToggle: (event: MouseEvent) => void;
};

export class TurnFoldView {
    readonly element = el('div', 'relative z-0');
    private readonly line: FoldLineView;
    private input: TurnFoldInput;
    private context: NativeContext;
    private label: readonly unknown[] = [];
    private liveHead: HTMLElement | undefined;
    private readonly shimmer = createShimmerSlot();

    constructor(input: TurnFoldInput, context: NativeContext) {
        this.input = input;
        this.context = context;
        this.line = new FoldLineView(input.onToggle);
        this.element.append(this.line.element);
        this.paint();
    }

    update(input: TurnFoldInput, context: NativeContext): void {
        this.input = input;
        this.context = context;
        this.line.setOnToggle(input.onToggle);
        this.paint();
    }

    private syncLabel(turn: TurnRecord, hoisted: ReadonlySet<string>, settled: boolean): void {
        const calls = turn.assistantMessages.flatMap((message) => message.parts.filter((part) => (
            part.type === 'tool' && !isSessionNoticePart(part) && !hoisted.has(part.id)
        )));
        const { i18n } = this.context;
        const description = activityDescription(turn.assistantMessages, calls, i18n.t);
        const hidden = this.input.hiddenItems ?? 0;
        const described = !settled || isActivityDescribed(description);
        const { files, countsComplete, phrases, summary } = description;
        const signature = described
            ? [i18n.locale, settled, hidden, ...(settled ? [files, countsComplete, summary.additions, summary.deletions, ...phrases.map((phrase) => phrase.text)] : [])]
            : [i18n.locale, 'thinking'];
        if (shallow(this.label, signature)) return;
        const animate = this.label[0] === i18n.locale;
        this.label = signature;
        if (!described) {
            this.line.showLabel(single(titleClause('thinking', i18n.t('chat.reasoningTrace.thinking'))), animate);
            this.liveHead = undefined;
            return;
        }
        const head = settled ? titleClause('worked', `${i18n.t('chat.exchange.worked')} ·`) : titleClause('working', i18n.t('chat.liveActivity.working'));
        this.liveHead = settled ? undefined : head.body;
        const activity = settled ? activityLabel(description, this.context) : { nodes: [], clauses: [] };
        const nodes: Node[] = [head.body, ...activity.nodes];
        const clauses: FoldClauseDom[] = [head, ...activity.clauses];
        if (hidden > 0) {
            const more = el('span', 'shrink-0');
            const text = textClause('hidden', null, document.createTextNode(`· ${i18n.t('chat.exchange.hiddenSteps', { count: hidden })}`), `· ${i18n.t('chat.exchange.hiddenSteps')}`, hidden);
            more.appendChild(text.body);
            nodes.push(more);
            clauses.push({ ...text, body: more });
        }
        this.line.showLabel({ nodes, clauses }, animate);
    }

    private paint(): void {
        const { turn, expanded, live } = this.input;
        syncAttribute(this.element, 'data-live-turn-activity', turn.turnId);
        this.line.sync({ icon: 'stack', failed: false, open: expanded });
        this.syncLabel(turn, shownPageIdsOf(turn), !live);
        this.shimmer(this.context.toolRows?.clockPaused ? undefined : this.liveHead);
    }

    dispose(): void {
        this.shimmer(undefined);
        this.line.dispose();
    }
}
