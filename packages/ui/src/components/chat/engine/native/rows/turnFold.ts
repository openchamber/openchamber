import { shallow } from 'zustand/shallow';
import { isSessionNoticePart } from '@/lib/opencode/session-notices';
import { isActivityDescribed, activityDescription } from '../../../components/activityDescription';
import type { TurnRecord } from '../../../lib/turns/types';
import { shownPageIdsOf } from '../assistant/assistantRowInput';
import { el, syncAttribute } from '../dom';
import type { NativeContext } from '../types';
import { FoldLineView } from './foldLine';
import { activityDescriptionNodes } from './lines';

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
    private label: readonly (string | number | boolean)[] = [];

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
        const title = (text: string) => {
            const label = el('span', 'shrink-0 text-[var(--tools-title)]');
            label.textContent = text;
            return label;
        };
        if (!settled || isActivityDescribed(description)) {
            const { files, countsComplete, labels, summary } = description;
            const signature = [i18n.locale, settled, hidden, files, countsComplete, summary.additions, summary.deletions, ...labels];
            if (shallow(this.label, settled ? signature : signature.slice(0, 3))) return;
            this.label = settled ? signature : signature.slice(0, 3);
            const nodes = settled
                ? [title(`${i18n.t('chat.exchange.worked')} ·`), ...activityDescriptionNodes(description, this.context)]
                : [title(i18n.t('chat.liveActivity.working'))];
            if (hidden > 0) {
                const more = el('span', 'shrink-0 opacity-70');
                more.textContent = `· ${i18n.t('chat.exchange.hiddenSteps', { count: hidden })}`;
                nodes.push(more);
            }
            this.line.replaceContent(...nodes);
        } else {
            const text = i18n.t('chat.reasoningTrace.thinking');
            if (shallow(this.label, [text])) return;
            this.label = [text];
            this.line.replaceContent(title(text));
        }
    }

    private paint(): void {
        const { turn, expanded, live } = this.input;
        syncAttribute(this.element, 'data-live-turn-activity', turn.turnId);
        this.line.sync({ icon: 'stack', failed: false, open: expanded });
        this.syncLabel(turn, shownPageIdsOf(turn), !live);
    }

    dispose(): void {
        this.line.dispose();
    }
}
