import type { ReactElement, RefObject } from 'react';
import type { Message, Part, ReasoningPart as ReasoningData, TextPart } from '@/lib/opencode/model';
import { readSessionNoticePart, readSessionReportPart } from '@/lib/opencode/session-notices';
import { isShownInPlace } from '@/lib/opencode/tools';
import { replacesScriptRow, scriptCards } from '@/lib/opencode/script-cards';
import { Checkbox } from '@/components/ui/checkbox';
import { useMessageSelectionStore } from '@/stores/useMessageSelectionStore';
import { isToolRowShown } from '../../../lib/turns/activityRows';
import type { MessageSlice } from '../../../lib/turns/timelineRows';
import type { ChatMessageEntry, TurnGroupingContext } from '../../../lib/turns/types';
import { ShownToolCard } from '../../../message/parts/ShownToolCard';
import { McpAppViews } from '../../../message/parts/McpAppViews';
import { hasMcpAppViews } from '@/lib/opencode/mcp-apps';
import { isExpandableTool } from '../../../message/parts/toolRenderUtils';
import type { StreamPhase, ToolPopupContent } from '../../../message/types';
import { el, islandHost, patchChildren, syncAttribute } from '../dom';
import type { IslandHandle } from '../islandHub';
import { createExpandableToolRow, createStaticToolRow } from '../tools';
import type { NativeContext } from '../types';
import { createAssistantTextPart } from './assistantTextPart';
import { createReasoningPart } from './reasoningPart';
import { createSessionNotice } from './sessionNotice';
import { TimelineNoticeView } from '../rows/timelineNotice';
import { createPartMotions } from './partMotion';

type PartsInput = {
    slice?: MessageSlice | null;
    rollingPreview?: boolean;
    parts: readonly Part[];
    messageId: string;
    sessionId: string;
    streamPhase: StreamPhase;
    turnGroupingContext?: TurnGroupingContext;
    answerSelectionKey: string | null;
    actions: HTMLElement | null;
};

type PartView = { node: ChildNode; dispose(): void };

const reportEntries = new WeakMap<Message, ChatMessageEntry>();
const reportEntry = (info: Message): ChatMessageEntry => {
    let entry = reportEntries.get(info);
    if (!entry) {
        entry = { info, parts: [] };
        reportEntries.set(info, entry);
    }
    return entry;
};

type AnswerSelection = {
    mark: HTMLElement;
    checked: boolean;
    showCheckbox: boolean;
    label: string;
    key: string;
    sessionId: string;
    control?: IslandHandle;
};
type TextView = PartView & ReturnType<typeof createAssistantTextPart> & { node: HTMLDivElement; selection?: AnswerSelection };

function syncSelectionMark(view: TextView, context: NativeContext, key: string | null, sessionId: string, showCheckbox: boolean) {
    syncAttribute(view.node, 'data-message-select-unit', key ?? undefined);
    const selection = context.user;
    const checked = key && selection?.sessionId === sessionId && selection.selecting
        ? selection.selectedKeys.has(key)
        : undefined;
    const previous = view.selection;
    if (!key || checked === undefined) {
        previous?.control?.dispose();
        previous?.mark.remove();
        view.selection = undefined;
        return;
    }
    const label = context.i18n.t('chat.messageSelection.selectAnswer');
    if (previous?.checked === checked && previous.showCheckbox === showCheckbox
        && previous.label === label && previous.key === key && previous.sessionId === sessionId) return;
    const next: AnswerSelection = { mark: previous?.mark ?? el('span'), checked, showCheckbox, label, key, sessionId, control: previous?.control };
    syncAttribute(next.mark, 'data-message-selection-mark', checked ? 'selected' : 'unselected');
    syncAttribute(next.mark, 'hidden', showCheckbox ? undefined : '');
    syncAttribute(next.mark, 'class', showCheckbox ? 'oc-message-selection-mark absolute z-10 flex size-5 items-center justify-center top-[0.1875rem]' : undefined);
    if (!previous) view.node.prepend(next.mark);
    if (showCheckbox) {
        const control = <Checkbox checked={checked} onChange={() => useMessageSelectionStore.getState().toggle(sessionId, key)}
            ariaLabel={label} className="size-4 min-h-4 min-w-4" iconClassName="[&_svg]:size-3" />;
        if (next.control) next.control.update(control);
        else next.control = context.islands.mount(next.mark, control);
    } else {
        next.control?.dispose();
        next.control = undefined;
    }
    view.selection = next;
}

export function createAssistantParts(content: HTMLDivElement, end: Comment, onShowPopup: (content: ToolPopupContent) => void) {
    const parts = new Map<string, PartView>();
    const textRef: RefObject<HTMLDivElement | null> = { current: null };
    const motions = createPartMotions<PartView>();

    return {
        textRef,
        update(input: PartsInput, context: NativeContext) {
            const { messageId, sessionId, slice, streamPhase, turnGroupingContext, answerSelectionKey } = input;
            const answer: ChildNode[] = [];
            const seen = new Set<string>();
            let lastText: HTMLDivElement | null = null;
            let placedActions = false;
            let sliceStarted = !slice?.from;
            const firstText = input.parts.find((part) => part.type === 'text');
            let lastTextIndex = -1;
            if (input.actions) {
                for (let index = input.parts.length - 1; index >= 0; index--) {
                    if (input.parts[index].type !== 'text') continue;
                    lastTextIndex = index;
                    break;
                }
            }

            function place<T extends PartView>(id: string, create: () => T): T {
                const key = `${messageId}:${id}`;
                seen.add(key);
                // SAFETY: Each key starts with a distinct renderer kind; that renderer owns its entry until disposal.
                let view = parts.get(key) as T | undefined;
                if (!view) {
                    view = create();
                    motions.enter(view.node);
                }
                parts.set(key, view);
                answer.push(view.node);
                return view;
            }

            function island(id: string, part: Part, render: () => ReactElement) {
                const view = place(id, () => {
                    const node = islandHost();
                    const handle = context.islands.mount(node, render());
                    return { node, handle, part, dispose: () => handle.dispose() };
                });
                if (view.part !== part) {
                    view.part = part;
                    view.handle.update(render());
                }
            }

            function textPart(id: string, part: TextPart, start: number, endOffset: number | undefined) {
                const view = place<TextView>(id, () => {
                    const node = el('div', undefined, { 'data-message-text-export-source': 'true' });
                    const anchor = node.ownerDocument.createComment('');
                    const text = createAssistantTextPart(anchor, onShowPopup);
                    node.append(anchor);
                    const result: TextView = {
                        ...text, node,
                        dispose() {
                            text.dispose();
                            result.selection?.control?.dispose();
                        },
                    };
                    return result;
                });
                lastText = view.node;
                const showCheckbox = Boolean(turnGroupingContext?.opensAnswerText) && part === firstText && start === 0;
                syncSelectionMark(view, context, answerSelectionKey, sessionId, showCheckbox);
                view.update({ part, messageId, streamPhase, start, end: endOffset }, context);
            }

            function reasoningText(id: string, part: ReasoningData) {
                const view = place(id, () => {
                    const node = content.ownerDocument.createComment('');
                    const text = createAssistantTextPart(node, onShowPopup);
                    return { node, text, dispose: () => text.dispose() };
                });
                view.text.update({ part, messageId, streamPhase, start: 0, end: undefined }, context);
                const element = view.text.visibleElement;
                if (element) answer.splice(answer.length - 1, 0, element);
            }

            for (const [index, part] of input.parts.entries()) {
                if (!sliceStarted) {
                    if (part.id !== slice?.from?.partId) continue;
                    sliceStarted = true;
                }
                if (slice?.to && (slice.to.offset === 0 ? part.id === slice.to.partId : input.parts[index - 1]?.id === slice.to.partId)) break;
                if (part.type === 'text') {
                    const start = slice?.from?.partId === part.id ? slice.from.offset : 0;
                    const endOffset = slice?.to?.partId === part.id && slice.to.offset > 0 ? slice.to.offset : undefined;
                    textPart(`text:${part.id || index}`, part, start, endOffset);
                    if (input.actions && index === lastTextIndex && endOffset === undefined) {
                        placedActions = true;
                        answer.push(input.actions);
                    }
                    continue;
                }
                if (part.type === 'reasoning') {
                    if (context.settings?.collapsibleThinkingBlocks ?? true) {
                        const view = place(`reasoning:${part.id || index}`, () => createReasoningPart(messageId, part.id));
                        if (!view.update(part, streamPhase, context)) {
                            answer.pop();
                            view.node.remove();
                        }
                    } else {
                        reasoningText(`reasoning-text:${part.id || index}`, part);
                    }
                    continue;
                }
                if (part.type !== 'tool') continue;
                const notice = readSessionNoticePart(part);
                if (notice) {
                    const view = place(`notice:${part.id}`, () => createSessionNotice(part.id));
                    view.update(part, notice, context);
                    if (view.element) answer.splice(answer.length - 1, 0, view.element);
                    continue;
                }
                const report = readSessionReportPart(part);
                if (report) {
                    const view = place(`report:${part.id}`, () => {
                        const row = new TimelineNoticeView({ message: reportEntry(report), inline: true }, context);
                        return { node: row.element, row, dispose: () => row.dispose() };
                    });
                    view.row.update({ message: reportEntry(report), inline: true }, context);
                    continue;
                }
                if (!isToolRowShown(part)) continue;
                if (isShownInPlace(part.tool, part.state)) {
                    island(`shown-tool:${part.id}`, part, () => <ShownToolCard part={part} onShowPopup={onShowPopup} />);
                    continue;
                }
                const cards = scriptCards(part);
                const toolName = part.tool?.toLowerCase() ?? '';
                if (replacesScriptRow(part, cards)) {
                    for (const card of cards) island(`shown-tool:${card.id}`, card, () => <ShownToolCard part={card} onShowPopup={onShowPopup} />);
                    continue;
                }
                if (isExpandableTool(toolName)) {
                    const props = { part, onShowPopup, animateTailText: false };
                    const view = place(`tool:${part.id}`, () => {
                        const tool = createExpandableToolRow(props, context);
                        return { node: tool.element, tool, part, context, dispose: () => tool.dispose() };
                    });
                    if (view.part !== part || view.context !== context) {
                        view.tool.update(props, context);
                        view.part = part;
                        view.context = context;
                    }
                } else {
                    const props = { toolName, activities: [{ id: part.id, turnId: '', messageId, partIndex: 0, part, kind: 'tool' as const }], animateTailText: false };
                    const view = place(`static:${part.id}`, () => {
                        const tool = createStaticToolRow(props, context);
                        return { node: tool.element, tool, part, context, dispose: () => tool.dispose() };
                    });
                    if (view.part !== part || view.context !== context) {
                        view.tool.update(props, context);
                        view.part = part;
                        view.context = context;
                    }
                }
                if (hasMcpAppViews(part)) island(`mcp-app:${part.id}`, part, () => <McpAppViews part={part} />);
                for (const card of cards) island(`shown-tool:${card.id}`, card, () => <ShownToolCard part={card} onShowPopup={onShowPopup} />);
            }

            for (const [id, view] of parts) {
                if (seen.has(id)) continue;
                parts.delete(id);
                motions.leave(view);
            }
            if (!placedActions && input.actions?.parentNode === content) input.actions.remove();
            patchChildren(content, motions.arrange(answer), end);
            motions.settle(input.rollingPreview);
            textRef.current = lastText;
            return lastTextIndex;
        },
        dispose() {
            motions.dispose();
            for (const part of parts.values()) part.dispose();
            parts.clear();
        },
    };
}
