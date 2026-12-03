import { shallow } from 'zustand/shallow';
import { isSessionNoticePart } from '@/lib/opencode/session-notices';
import { isActivityDescribed, activityDescription } from '../../../components/activityDescription';
import { finalActivityContentId, foldContentId } from '../../../components/useTurnFold';
import { activityPreviewAnchor, glideActivityRows, observeLiveRowsFloor } from '../../../lib/activityPreviewMotion';
import { activityRowParts, LIVE_ACTIVITY_VISIBLE_ROWS, planActivityTrim } from '../../../lib/turns/activityRows';
import type { ChatMessageEntry, TurnRecord } from '../../../lib/turns/types';
import { createNativeAssistantMessage, type AssistantMessageInput } from '../assistant/assistantMessage';
import { foldActivityOf } from '../assistant/assistantRowInput';
import { el, patchChildren, syncAttribute } from '../dom';
import type { NativeContext, NativeView } from '../types';
import { createActivityCollapse, syncActivityCollapse } from './activityCollapse';
import { registerFoldInteraction } from '../../../components/liveActivityRegistry';
import { FoldIslands } from './foldIslands';
import { FoldLineView } from './foldLine';
import { activityDescriptionNodes } from './lines';
import { TimelineNoticeView, isNoticeEntry } from './timelineNotice';
import { TurnPagesView, type TurnPagesInput } from './turnPages';

export type TurnFoldInput = Pick<TurnPagesInput, 'shownPartStreamPhase'> & {
    turn: TurnRecord;
    hasLaterAssistant: boolean;
    expanded: boolean;
    closed: boolean;
    finalMessageId: string | undefined;
    liftedQuestionIds?: readonly string[];
    onToggle: () => void;
    messageInputs: (message: ChatMessageEntry) => AssistantMessageInput;
};

type MessageView =
    | { kind: 'assistant'; view: NativeView<AssistantMessageInput>; element: HTMLElement }
    | { kind: 'notice'; view: TimelineNoticeView; element: HTMLElement };

type Preview = {
    floor: HTMLDivElement;
    content: HTMLDivElement;
    collapse: HTMLDivElement;
    rows: HTMLDivElement;
    hiddenRows: number;
    stopFloor?: () => void;
    pages?: TurnPagesView;
};

function releaseMessage(message: MessageView): void {
    message.view.dispose();
    message.element.remove();
}

export class TurnFoldView {
    readonly element = el('div', 'relative z-0');
    private readonly line: FoldLineView;
    private readonly islands: FoldIslands;
    private readonly unregister: () => void;
    private readonly messages = new Map<string, MessageView>();
    private input: TurnFoldInput;
    private context: NativeContext;
    private sourceContext: NativeContext;
    private interactionHolds = 0;
    private refreshQueued = false;
    private disposed = false;
    private preview: Preview | undefined;
    private trim: ReturnType<typeof planActivityTrim> | null = null;
    private pageMessageId: string | undefined;
    private label: readonly (string | number | boolean)[] = [];

    constructor(input: TurnFoldInput, context: NativeContext) {
        this.input = input;
        this.sourceContext = context;
        this.islands = new FoldIslands(context.islands, { hold: this.hold, release: this.release, pagesShown: false });
        const islands = this.islands;
        this.unregister = registerFoldInteraction(this.element, {
            hold: this.hold, release: this.release, subscribe: islands.subscribe, get pagesShown() { return islands.pagesShown; },
        });
        this.context = { ...context, islands: this.islands };
        this.line = new FoldLineView(input.onToggle);
        this.element.append(this.line.element);
        this.paint();
    }

    private readonly hold = () => {
        if (this.disposed || !this.preview) return;
        this.interactionHolds += 1;
        if (this.interactionHolds === 1) this.scheduleRefresh();
    };

    private readonly release = () => {
        if (this.disposed || this.interactionHolds === 0) return;
        this.interactionHolds -= 1;
        if (this.interactionHolds === 0) this.scheduleRefresh();
    };

    private scheduleRefresh(): void {
        if (this.refreshQueued) return;
        this.refreshQueued = true;
        queueMicrotask(() => {
            this.refreshQueued = false;
            if (this.disposed) return;
            this.paint();
            this.islands.requestCommit();
        });
    }

    update(input: TurnFoldInput, context: NativeContext): void {
        this.input = input;
        this.line.setOnToggle(input.onToggle);
        if (this.sourceContext !== context) {
            this.sourceContext = context;
            this.context = { ...context, islands: this.islands };
        }
        this.paint();
    }

    private syncLabel(turn: TurnRecord, hoisted: ReadonlySet<string>, settled: boolean): void {
        const calls = turn.assistantMessages.flatMap((message) => message.parts.filter((part) => (
            part.type === 'tool' && !isSessionNoticePart(part) && !hoisted.has(part.id)
        )));
        const { i18n } = this.context;
        const description = activityDescription(turn.assistantMessages, calls, i18n.t);
        if (isActivityDescribed(description)) {
            const { files, countsComplete, labels, summary } = description;
            const signature = [i18n.locale, files, countsComplete, summary.additions, summary.deletions, ...labels];
            if (shallow(this.label, signature)) return;
            this.label = signature;
            this.line.replaceContent(...activityDescriptionNodes(description, this.context));
        } else {
            const text = i18n.t(settled ? 'chat.reasoningTrace.thinking' : 'chat.liveActivity.working');
            if (shallow(this.label, [text])) return;
            this.label = [text];
            const label = el('span', 'shrink-0 text-[var(--tools-title)]');
            label.textContent = text;
            this.line.replaceContent(label);
        }
    }

    private paint(): void {
        const { turn, hasLaterAssistant, expanded, closed, finalMessageId, shownPartStreamPhase } = this.input;
        const context = this.context;
        const { final, pages, ids } = foldActivityOf(turn, finalMessageId);
        const contentId = foldContentId(turn.turnId);
        const settled = Boolean(final) || hasLaterAssistant;
        syncAttribute(this.element, 'data-live-turn-activity', turn.turnId);
        this.line.sync({ icon: 'stack', failed: false, open: expanded, controls: final ? `${contentId} ${finalActivityContentId(turn.turnId)}` : contentId });
        this.syncLabel(turn, ids, settled);
        if (expanded) {
            this.trim = null;
            this.pageMessageId = undefined;
            this.clearPreview();
            return;
        }

        const lastMessage = turn.assistantMessages.at(-1)?.info;
        const failed = lastMessage?.role === 'assistant' && lastMessage.error !== undefined;
        const previewing = !settled && !closed && ((context.settings?.showLiveActivityPreview ?? true) || failed);
        const held = this.interactionHolds > 0;
        const isExpanded = held || previewing;
        const activityMessages = final ? turn.assistantMessages.filter((message) => message !== final) : turn.assistantMessages;
        const pagesShown = !final && pages.length > 0;
        if (!held) {
            const reasoning = context.settings?.showReasoningTraces ?? true;
            this.trim = planActivityTrim(
                activityMessages.map((message) => activityRowParts(message.parts, reasoning).filter((part) => !ids.has(part.id)).length),
                LIVE_ACTIVITY_VISIBLE_ROWS,
            );
            this.pageMessageId = final ? undefined : pages.at(-1)?.messageID;
        }
        const hiddenMessages = this.trim?.hiddenMessages ?? 0;
        const hiddenRows = this.trim?.hiddenRows ?? 0;
        const skippedRows = this.trim?.skipRows ?? 0;
        const firstId = activityMessages[hiddenMessages]?.info.id;
        const rowSkip = skippedRows > 0 && firstId ? { messageId: firstId, rows: skippedRows } : null;
        const pageIndex = this.pageMessageId ? activityMessages.findIndex((message) => message.info.id === this.pageMessageId) : -1;
        const split = pageIndex < 0 ? activityMessages.length : Math.max(hiddenMessages, pageIndex + 1);

        const preview = this.preview ?? this.createPreview();
        const anchor = previewing && hiddenRows > preview.hiddenRows ? activityPreviewAnchor(preview.rows) : undefined;
        preview.hiddenRows = hiddenRows;
        this.islands.setPagesShown(pagesShown);
        syncActivityCollapse(preview.collapse, isExpanded, contentId);
        const above: HTMLElement[] = [];
        const below: HTMLElement[] = [];
        const retained = new Set<string>();
        for (let index = hiddenMessages; index < activityMessages.length; index++) {
            const isAbove = index < split;
            if (!(isExpanded || (!isAbove && settled && !closed))) continue;
            const message = activityMessages[index];
            const node = this.renderMessage(message, ids, rowSkip);
            if (!node) continue;
            retained.add(message.info.id);
            (isAbove ? above : below).push(node);
        }
        for (const [id, view] of this.messages) {
            if (retained.has(id)) continue;
            releaseMessage(view);
            this.messages.delete(id);
        }

        if (isExpanded) {
            if (!preview.rows.parentNode) preview.collapse.append(preview.rows);
            patchChildren(preview.rows, above);
        } else if (preview.rows.parentNode) {
            preview.rows.remove();
            for (const animation of preview.rows.getAnimations?.() ?? []) animation.cancel();
        }
        const contents = [preview.collapse];
        if (pagesShown) {
            preview.pages ??= new TurnPagesView();
            preview.pages.update({ pages, shownPartStreamPhase }, context);
            contents.push(preview.pages.element);
        } else if (preview.pages) {
            preview.pages.dispose();
            preview.pages.element.remove();
            preview.pages = undefined;
        }
        patchChildren(preview.content, [...contents, ...below]);
        if (anchor) glideActivityRows(preview.rows, anchor);
        if (held || previewing) {
            preview.stopFloor ??= observeLiveRowsFloor(preview.floor, preview.content);
        } else if (preview.stopFloor) {
            preview.stopFloor();
            preview.stopFloor = undefined;
            if (preview.floor.style.minHeight) preview.floor.style.minHeight = '';
        }
    }

    private renderMessage(message: ChatMessageEntry, hoistedPages: ReadonlySet<string>, activityRowSkip: AssistantMessageInput['activityRowSkip']): HTMLElement | undefined {
        const id = message.info.id;
        const previous = this.messages.get(id);
        if (message.info.role === 'assistant') {
            const input = { ...this.input.messageInputs(message), activityRowSkip, hoistedPages, liveFinalActivity: null };
            if (previous?.kind === 'assistant') {
                previous.view.update(input, this.context);
                return previous.element;
            }
            if (previous) releaseMessage(previous);
            const view = createNativeAssistantMessage(input, this.context);
            this.messages.set(id, { kind: 'assistant', view, element: view.element });
            return view.element;
        }
        if (!isNoticeEntry(message)) return;
        const input = { message };
        if (previous?.kind === 'notice') {
            previous.view.update(input, this.context);
            return previous.view.visible ? previous.element : undefined;
        }
        if (previous) releaseMessage(previous);
        const view = new TimelineNoticeView(input, this.context);
        this.messages.set(id, { kind: 'notice', view, element: view.element });
        return view.visible ? view.element : undefined;
    }

    private createPreview(): Preview {
        const floor = el('div');
        const content = el('div');
        const collapse = createActivityCollapse();
        const rows = el('div');
        content.append(collapse);
        floor.append(content);
        this.element.append(floor);
        const preview = { floor, content, collapse, rows, hiddenRows: 0 };
        this.preview = preview;
        return preview;
    }

    private clearPreview(): void {
        if (!this.preview) return;
        this.interactionHolds = 0;
        for (const view of this.messages.values()) releaseMessage(view);
        this.messages.clear();
        this.preview.stopFloor?.();
        this.preview.pages?.dispose();
        for (const animation of this.preview.rows.getAnimations?.() ?? []) animation.cancel();
        this.preview.floor.remove();
        this.preview = undefined;
    }

    dispose(): void {
        this.disposed = true;
        this.unregister();
        this.clearPreview();
        this.line.dispose();
    }
}
