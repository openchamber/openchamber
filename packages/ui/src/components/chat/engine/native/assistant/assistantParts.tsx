import type { ContextType, ReactElement, RefObject } from 'react';
import type { Part, ReasoningPart as ReasoningData, TextPart } from '@/lib/opencode/model';
import { readSessionNoticePart } from '@/lib/opencode/session-notices';
import { isQuestionTool, isShownInPlace } from '@/lib/opencode/tools';
import { isInvisibleText } from '@/lib/invisibleText';
import { Checkbox } from '@/components/ui/checkbox';
import { useMessageSelectionStore } from '@/stores/useMessageSelectionStore';
import { LiveFinalActivityContext, ShownPartStreamPhaseContext } from '../../../components/liveActivityContext';
import { ActivityRowSkipContext, isActivityRowPart, isToolRowShown } from '../../../lib/turns/activityRows';
import type { MessageSlice } from '../../../lib/turns/timelineRows';
import type { TurnGroupingContext } from '../../../lib/turns/types';
import { ShownPartCard, ShownToolCard } from '../../../message/parts/ShownToolCard';
import { isExpandableTool } from '../../../message/parts/toolRenderUtils';
import type { StreamPhase, ToolPopupContent } from '../../../message/types';
import { el, islandHost, patchChildren, syncAttribute } from '../dom';
import type { IslandHandle } from '../islandHub';
import { createExpandableToolRow, createStaticToolRow } from '../tools';
import type { NativeContext } from '../types';
import { createActivityCollapse, syncActivityCollapse } from '../rows/activityCollapse';
import { createAssistantTextPart } from './assistantTextPart';
import { createReasoningPart } from './reasoningPart';
import { createSessionNotice } from './sessionNotice';
import { QuestionTurnHeader } from '../../../components/QuestionTurnHeader';
import { questionPartSuppressed } from '../../../lib/questionEntries';

export type AssistantRowValues = {
    slice?: MessageSlice | null;
    liveFinalActivity?: ContextType<typeof LiveFinalActivityContext>;
    hoistedPages?: ReadonlySet<string> | null;
    shownPartStreamPhase?: ContextType<typeof ShownPartStreamPhaseContext>;
    activityRowSkip?: ContextType<typeof ActivityRowSkipContext>;
    question?: { part: Part; messageId: string; placement: 'row' | 'preview' };
    inFoldPreview?: boolean;
    liftedQuestionParts?: ReadonlySet<string> | null;
};

type PartsInput = AssistantRowValues & {
    parts: readonly Part[];
    messageId: string;
    sessionId: string;
    streamPhase: StreamPhase;
    hasStopFinish: boolean;
    turnGroupingContext?: TurnGroupingContext;
    answerSelectionKey: string | null;
    actions: HTMLElement | null;
};

type PartView = { node: ChildNode; dispose(): void };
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
    let collapse: HTMLDivElement | undefined;
    const textRef: RefObject<HTMLDivElement | null> = { current: null };

    return {
        textRef,
        update(input: PartsInput, context: NativeContext) {
            const { messageId, sessionId, slice, streamPhase, turnGroupingContext, answerSelectionKey, liveFinalActivity, hoistedPages, inFoldPreview, liftedQuestionParts } = input;
            const finalActivity = liveFinalActivity?.messageId === messageId && input.hasStopFinish ? liveFinalActivity : null;
            const answer: ChildNode[] = [];
            const activity: ChildNode[] = [];
            const seen = new Set<string>();
            let activityCount = 0;
            let lastText: HTMLDivElement | null = null;
            let hasRenderedAnswerText = false;
            let placedActions = false;
            let sliceStarted = !slice?.from;
            let skip = input.activityRowSkip?.messageId === messageId ? input.activityRowSkip.rows : 0;
            const firstText = input.parts.find((part) => part.type === 'text');
            let lastTextIndex = -1;
            if (input.actions) {
                for (let index = input.parts.length - 1; index >= 0; index--) {
                    if (input.parts[index].type !== 'text') continue;
                    lastTextIndex = index;
                    break;
                }
            }

            function place<T extends PartView>(id: string, target: ChildNode[], create: () => T): T | undefined {
                if (target === activity) {
                    activityCount++;
                    if (!finalActivity?.expanded) return;
                }
                const key = `${messageId}:${id}`;
                seen.add(key);
                // SAFETY: Each key starts with a distinct renderer kind; that renderer owns its entry until disposal.
                let view = parts.get(key) as T | undefined;
                if (!view) {
                    view = create();
                    parts.set(key, view);
                }
                target.push(view.node);
                return view;
            }

            function island(id: string, target: ChildNode[], part: Part, phase: StreamPhase | undefined, render: () => ReactElement) {
                const view = place(id, target, () => {
                    const node = islandHost();
                    const handle = context.islands.mount(node, render());
                    return { node, handle, part, phase, dispose: () => handle.dispose() };
                });
                if (view && (view.part !== part || view.phase !== phase)) {
                    view.part = part;
                    view.phase = phase;
                    view.handle.update(render());
                }
            }

            function textPart(id: string, target: ChildNode[], part: TextPart, start: number, endOffset: number | undefined) {
                const view = place<TextView>(id, target, () => {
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
                if (!view) return;
                lastText = view.node;
                const showCheckbox = Boolean(turnGroupingContext?.opensAnswerText) && part === firstText && start === 0;
                syncSelectionMark(view, context, answerSelectionKey, sessionId, showCheckbox);
                view.update({ part, messageId, streamPhase, start, end: endOffset }, context);
            }

            function reasoningText(id: string, target: ChildNode[], part: ReasoningData) {
                const view = place(id, target, () => {
                    const node = content.ownerDocument.createComment('');
                    const text = createAssistantTextPart(node, onShowPopup);
                    return { node, text, dispose: () => text.dispose() };
                });
                if (!view) return;
                view.text.update({ part, messageId, streamPhase, start: 0, end: undefined }, context);
                const element = view.text.visibleElement;
                if (element) target.splice(target.length - 1, 0, element);
            }

            for (const [index, part] of input.parts.entries()) {
                if (!sliceStarted) {
                    if (part.id !== slice?.from?.partId) continue;
                    sliceStarted = true;
                }
                if (slice?.to && (slice.to.offset === 0 ? part.id === slice.to.partId : input.parts[index - 1]?.id === slice.to.partId)) break;
                if (skip > 0 && isActivityRowPart(part) && !hoistedPages?.has(part.id)) {
                    skip--;
                    continue;
                }
                const target = finalActivity && part.type !== 'text' ? activity : answer;
                if (part.type === 'text') {
                    if (part.id && hoistedPages?.has(part.id)) continue;
                    const start = slice?.from?.partId === part.id ? slice.from.offset : 0;
                    const endOffset = slice?.to?.partId === part.id && slice.to.offset > 0 ? slice.to.offset : undefined;
                    hasRenderedAnswerText ||= start > 0 || Boolean(slice?.from && part.id !== firstText?.id);
                    if (finalActivity && !hasRenderedAnswerText && start === 0) {
                        for (const page of finalActivity.pages) {
                            const phase = input.shownPartStreamPhase?.(page.messageID) ?? 'completed';
                            island(`page:${page.id}`, target, page, phase, () => (
                                <ShownPartStreamPhaseContext.Provider value={() => phase}>
                                    <ShownPartCard part={page} onShowPopup={onShowPopup} />
                                </ShownPartStreamPhaseContext.Provider>
                            ));
                        }
                    }
                    hasRenderedAnswerText = true;
                    textPart(`text:${part.id || index}`, target, part, start, endOffset);
                    if (input.actions && index === lastTextIndex && endOffset === undefined) {
                        placedActions = true;
                        target.push(input.actions);
                    }
                    continue;
                }
                if (part.type === 'reasoning') {
                    const ended = part.time?.end !== undefined || (streamPhase !== 'streaming' && streamPhase !== 'cooldown');
                    if (!(ended && isInvisibleText(part.text))) {
                        if (context.settings?.collapsibleThinkingBlocks ?? true) {
                            const view = place(`reasoning:${part.id || index}`, target, () => createReasoningPart(messageId, part.id));
                            if (view && !view.update(part, streamPhase, context)) {
                                target.pop();
                                view.node.remove();
                            }
                        } else {
                            reasoningText(`reasoning-text:${part.id || index}`, target, part);
                        }
                    }
                    continue;
                }
                if (part.type !== 'tool') continue;
                const notice = readSessionNoticePart(part);
                if (notice) {
                    const view = place(`notice:${part.id}`, target, () => createSessionNotice(part.id));
                    if (view) {
                        view.update(part, notice, context);
                        if (view.element) target.splice(target.length - 1, 0, view.element);
                    }
                    continue;
                }
                if (!isToolRowShown(part)) continue;
                const toolName = part.tool?.toLowerCase() ?? '';
                if (isQuestionTool(toolName) && questionPartSuppressed(part, context.formsInChat)) continue;
                if (inFoldPreview && isQuestionTool(toolName) && liftedQuestionParts?.has(part.id)) continue;
                if (inFoldPreview && isQuestionTool(toolName)) {
                    island(`question:${part.id}`, target, part, undefined, () => (
                        <QuestionTurnHeader part={part} messageId={messageId} pinnable={false} placement="preview" />
                    ));
                    continue;
                }
                if (isShownInPlace(part.tool, part.state)) {
                    if (!hoistedPages?.has(part.id)) {
                        island(`shown-tool:${part.id}`, target, part, undefined, () => <ShownToolCard part={part} onShowPopup={onShowPopup} />);
                    }
                    continue;
                }
                if (isExpandableTool(toolName)) {
                    const props = { part, onShowPopup, animateTailText: false };
                    const view = place(`tool:${part.id}`, target, () => {
                        const tool = createExpandableToolRow(props, context);
                        return { node: tool.element, tool, part, context, dispose: () => tool.dispose() };
                    });
                    if (view && (view.part !== part || view.context !== context)) {
                        view.tool.update(props, context);
                        view.part = part;
                        view.context = context;
                    }
                } else {
                    const props = { toolName, activities: [{ id: part.id, turnId: '', messageId, partIndex: 0, part, kind: 'tool' as const }], animateTailText: false };
                    const view = place(`static:${part.id}`, target, () => {
                        const tool = createStaticToolRow(props, context);
                        return { node: tool.element, tool, part, context, dispose: () => tool.dispose() };
                    });
                    if (view && (view.part !== part || view.context !== context)) {
                        view.tool.update(props, context);
                        view.part = part;
                        view.context = context;
                    }
                }
            }

            for (const [id, view] of parts) {
                if (seen.has(id)) continue;
                view.dispose();
                view.node.remove();
                parts.delete(id);
            }
            if (finalActivity && (!slice?.from || activityCount > 0)) {
                collapse ??= createActivityCollapse();
                syncActivityCollapse(collapse, finalActivity.expanded, slice?.from ? undefined : finalActivity.contentId);
                patchChildren(collapse, activity);
                answer.unshift(collapse);
            } else {
                collapse?.remove();
                collapse = undefined;
            }
            if (!placedActions && input.actions?.parentNode === content) input.actions.remove();
            patchChildren(content, answer, end);
            textRef.current = lastText;
            return lastTextIndex;
        },
        dispose() {
            for (const part of parts.values()) part.dispose();
            parts.clear();
        },
    };
}
