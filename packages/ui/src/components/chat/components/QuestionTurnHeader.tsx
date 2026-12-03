import React from 'react';

import { useDeviceInfo } from '@/lib/device';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { hasTextSelectionInside } from '@/lib/textSelection';
import type { Part } from '@/lib/opencode/model';
import { useUIStore } from '@/stores/useUIStore';
import { useRowsWithinScreenShare } from '@/hooks/useRowsWithinScreenShare';
import { useStickyRowCovered } from '@/hooks/useStickyRowCovered';
import { useQuestionBarDisclosure } from '@/hooks/useQuestionBarDisclosure';
import { Icon } from '@/components/icon/Icon';
import {
    answerChoices,
    questionCardState,
    questionEntriesForPart,
    questionPartSuppressed,
    questionSentence,
    questionStateKey,
    unansweredQuestionState,
    withoutRecommendation,
    withoutRecommendationPicks,
    type QuestionAnswerEntry,
    type QuestionOption,
    type UnansweredQuestionState,
} from '../lib/questionEntries';
import { STICKY_ROW_OFFSET } from '../lib/turns/stickyPrompt';
import { useQuestionOpen, writeQuestionOpen } from '../lib/questionExpandedState';
import { FormDockModeContext } from '../formsInChat';
import { stickyHeaderBackground } from './stickyHeaderBackground';
import { USER_BUBBLE_TEXT_LINK_CLASS } from '../message/body/userBubbleLinkStyle';
import { USER_BUBBLE_HAIRLINE_CLASS, USER_BUBBLE_SHELL_CLASS, userBubbleStyle } from '../message/body/userBubbleStyle';

const RAIL_STYLE: React.CSSProperties = { borderColor: 'color-mix(in srgb, var(--primary) 45%, transparent)' };
const MARK_STYLE: React.CSSProperties = { color: 'var(--primary)' };

const CARD_STYLE: React.CSSProperties = userBubbleStyle('var(--chat-user-message-bg)');

const LINK_STYLE: React.CSSProperties = { minHeight: 0, minWidth: 0 };

const COLLAPSED_LIST_SHARE = 0.15;
const MORE_LINE_PX = 24;
const BAR_HANDOVER_PX = 40;

const OptionMark: React.FC<{ chosen: boolean; multiple: boolean }> = ({ chosen, multiple }) => (
    <span
        aria-hidden="true"
        className={cn('mt-[5px] flex size-3.5 flex-shrink-0 items-center justify-center border', multiple ? 'rounded-[3px]' : 'rounded-full')}
        style={{ borderColor: chosen ? 'var(--primary)' : 'color-mix(in srgb, var(--primary) 45%, transparent)' }}
    >
        {chosen ? (
            multiple
                ? <Icon name="check" className="size-2.5" style={MARK_STYLE} />
                : <span className="size-1.5 rounded-full" style={{ backgroundColor: 'var(--primary)' }} />
        ) : null}
    </span>
);

const QuestionOptionRow: React.FC<{ option: QuestionOption; chosen: boolean; multiple: boolean }> = ({ option, chosen, multiple }) => {
    const { t } = useI18n();
    return (
        <div className="flex items-start gap-2.5">
            <OptionMark chosen={chosen} multiple={multiple} />
            <span className="min-w-0">
                <span
                    dir="auto"
                    className={cn('block break-words typography-markdown leading-snug oc-ui-start-align', chosen ? 'font-medium text-foreground' : 'text-muted-foreground')}
                >
                    {option.label}
                </span>
                {option.description ? (
                    <span dir="auto" className="block break-words typography-meta text-muted-foreground oc-ui-start-align">
                        {option.description}
                    </span>
                ) : null}
                {chosen ? <span className="sr-only">{t('chat.questionCard.chosen')}</span> : null}
            </span>
        </div>
    );
};

interface AnsweredEntry {
    entry: QuestionAnswerEntry;
    answer: string;
    unanswered: UnansweredQuestionState;
}

const shownAnswer = (entry: QuestionAnswerEntry): string => {
    if (!entry.answer) return '';
    const answer = entry.answer.trim();
    return entry.multiple ? withoutRecommendationPicks(answer) : withoutRecommendation(answer);
};

interface QuestionCardProps {
    answered: readonly AnsweredEntry[];
    unansweredText: (state: UnansweredQuestionState) => string;
    open: boolean;
    onToggle: () => void;
    toggleRef?: React.Ref<HTMLButtonElement>;
    isMobile: boolean;
    placement: 'row' | 'preview';
}

const QuestionCard: React.FC<QuestionCardProps> = ({
    answered, unansweredText, open, onToggle, toggleRef, isMobile, placement,
}) => {
    const { t } = useI18n();
    const listRef = React.useRef<HTMLDivElement>(null);
    const contentKey = answered.map(({ entry, answer }) => `${entry.partId}\u0000${answer}`).join('\u0001');
    const hiddenRows = useRowsWithinScreenShare(listRef, !open, COLLAPSED_LIST_SHARE, MORE_LINE_PX, contentKey);

    const entryBlock = ({ entry, answer, unanswered }: AnsweredEntry, index: number) => {
        const { chosen: picked, other } = answerChoices(entry);
        return (
            <div key={`${entry.partId}:${index}`} data-question-row="" className="min-w-0 space-y-0.5 border-s-3 ps-3" style={RAIL_STYLE}>
                {open && entry.header ? (
                    <div dir="auto" className="typography-micro text-muted-foreground ps-5 oc-ui-start-align">{entry.header}</div>
                ) : null}
                <div className="flex min-w-0 items-start gap-1.5 typography-meta text-foreground/70" title={entry.question} data-context-icon="question">
                    <Icon name="question" className="mt-0.5 size-3.5 shrink-0" style={MARK_STYLE} />
                    <span dir="auto" className={cn('min-w-0 oc-ui-start-align', !open && 'line-clamp-1')}>{questionSentence(entry.question)}</span>
                </div>
                {open ? (
                    <div className="space-y-1.5 pt-1">
                        {entry.options.map((option) => (
                            <QuestionOptionRow key={option.label} option={option} chosen={picked.has(option.label)} multiple={entry.multiple} />
                        ))}
                        {!answer ? (
                            <div dir="auto" className="typography-markdown italic leading-snug text-muted-foreground oc-ui-start-align">{unansweredText(unanswered)}</div>
                        ) : null}
                        {answer && other ? (
                            <div className="flex items-start gap-2.5">
                                <OptionMark chosen multiple={entry.multiple} />
                                <span dir="auto" className="min-w-0 whitespace-pre-wrap break-words typography-markdown font-medium leading-snug text-foreground oc-ui-start-align">
                                    {other}
                                </span>
                                <span className="sr-only">{t('chat.questionCard.chosen')}</span>
                            </div>
                        ) : null}
                    </div>
                ) : answer ? (
                    <div dir="auto" className="line-clamp-1 whitespace-pre-wrap break-words typography-markdown font-medium leading-snug text-foreground oc-ui-start-align">
                        {answer}
                    </div>
                ) : (
                    <div dir="auto" className="typography-markdown italic leading-snug text-muted-foreground oc-ui-start-align" data-question-card-state={unanswered}>
                        {unansweredText(unanswered)}
                    </div>
                )}
            </div>
        );
    };

    return (
        <div className={cn('relative z-10 flex flex-col items-end', placement === 'preview' ? 'py-1.5' : undefined)} data-question-turn-header="">
            <div className="pointer-events-auto max-w-[85%]">
                <div className={cn('select-text', USER_BUBBLE_SHELL_CLASS, USER_BUBBLE_HAIRLINE_CLASS)} style={CARD_STYLE} data-question-card-bubble="">
                    <div
                        ref={listRef}
                        className={cn(
                            'space-y-2.5',
                            open ? cn(isMobile ? 'max-h-[30dvh]' : 'max-h-[40dvh]', 'overflow-y-auto overscroll-contain') : 'cursor-pointer',
                        )}
                        onClick={(event) => {
                            if (!open && !hasTextSelectionInside(event.currentTarget)) onToggle();
                        }}
                    >
                        {answered.map(entryBlock)}
                    </div>
                    {!open && hiddenRows > 0 ? (
                        <div className="mt-1 typography-meta text-muted-foreground">
                            {t('chat.questionCard.moreQuestions', { count: hiddenRows })}
                        </div>
                    ) : null}
                    <div className="mt-1 flex min-w-0 items-center justify-end gap-1.5 text-sm text-muted-foreground">
                        <button
                            ref={toggleRef}
                            type="button"
                            onClick={onToggle}
                            className={cn('shrink-0', USER_BUBBLE_TEXT_LINK_CLASS)}
                            style={LINK_STYLE}
                            aria-expanded={open}
                        >
                            {t(open ? 'chat.message.userText.showLess' : 'chat.message.userText.showMore')}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};

export const QuestionTurnHeader: React.FC<{
    part: Part;
    messageId: string;
    open?: boolean;
    onToggle?: (partId: string) => void;
    pinnable?: boolean;
    placement: 'row' | 'preview';
}> = ({ part, messageId, open: controlledOpen, onToggle, pinnable = true, placement }) => {
    const { isMobile } = useDeviceInfo();
    const { t } = useI18n();
    const autoExpandAnsweredQuestions = useUIStore((state) => state.autoExpandAnsweredQuestions);
    const readerOpen = useQuestionOpen(part.id, autoExpandAnsweredQuestions);
    const open = controlledOpen ?? readerOpen;
    const sticks = useUIStore((state) => state.stickyUserHeader);
    const formsInChat = React.useContext(FormDockModeContext) === 'in-chat';
    const entries = React.useMemo(() => questionEntriesForPart(part, messageId), [part, messageId]);
    const cardState = questionCardState(part);
    const answered = React.useMemo<AnsweredEntry[]>(
        () => (cardState === null ? [] : entries.map((entry) => ({
            entry,
            answer: shownAnswer(entry),
            unanswered: unansweredQuestionState(entry, cardState),
        }))),
        [entries, cardState],
    );
    const pinned = pinnable && sticks && cardState === 'answered';
    const barred = pinned && answered.length > 1;
    const { flowRef, covered } = useStickyRowCovered(barred, BAR_HANDOVER_PX);
    const bar = useQuestionBarDisclosure();
    const toggle = React.useCallback(() => {
        if (onToggle) {
            onToggle(part.id);
            return;
        }
        writeQuestionOpen(part.id, !open);
    }, [onToggle, part.id, open]);

    if (answered.length === 0 || cardState === null) return null;
    if (questionPartSuppressed(part, formsInChat)) return null;
    const reply = part.type === 'tool' && part.state.status === 'completed' ? part.state.output.trim() : '';
    const unreadable = cardState === 'answered' && answered.every(({ answer }) => !answer);
    const unansweredText = (state: UnansweredQuestionState) => (
        unreadable ? reply || t('chat.htmlRender.unanswered') : t(questionStateKey(state))
    );
    const card = (
        <QuestionCard
            answered={answered} unansweredText={unansweredText} open={open} onToggle={toggle}
            toggleRef={bar.cardRef} isMobile={isMobile} placement={placement}
        />
    );

    if (!pinned) return card;
    if (!barred) {
        return (
            <div className={cn('sticky top-0 z-20 w-full [overflow-anchor:none]', isMobile ? '-mt-2 pt-2 pb-4' : '-mt-4 pt-4 pb-9')} data-turn-sticky-header="" data-question-sticky="" style={stickyHeaderBackground(isMobile)}>
                {card}
            </div>
        );
    }

    const background = stickyHeaderBackground(isMobile);
    const barPanel = (
        <div className={cn('chat-message-column relative', isMobile ? 'pt-4 pb-4' : 'pt-7 pb-9')}>
            <div className="flex justify-end">
                <button
                    ref={bar.barRef}
                    type="button"
                    onClick={bar.toggle}
                    aria-expanded={bar.open}
                    className={cn('pointer-events-auto flex min-w-0 max-w-[85%] items-center gap-2 border px-3 py-1.5 text-start', USER_BUBBLE_HAIRLINE_CLASS)}
                    style={CARD_STYLE}
                >
                    <span aria-hidden="true" className="h-4 shrink-0 border-s-3" style={RAIL_STYLE} />
                    <span className="shrink-0 typography-meta text-foreground/70">
                        {t('chat.questionCard.answerCount', { count: answered.length })}
                    </span>
                    <span dir="auto" className="min-w-0 truncate typography-markdown font-medium leading-snug text-foreground oc-ui-start-align">
                        {answered.map(({ answer, unanswered }) => answer || unansweredText(unanswered)).join(', ')}
                    </span>
                </button>
            </div>
        </div>
    );
    if (bar.open) {
        return (
            <div className={cn('relative w-full [overflow-anchor:none]', isMobile ? 'pb-4' : 'pb-9')} data-question-sticky="" style={background}>
                <div className={cn('relative', isMobile ? '-top-2' : '-top-4')} data-turn-sticky-header="" data-question-bar="" style={background}>
                    {barPanel}
                </div>
                <div ref={flowRef}>
                    <QuestionCard answered={answered} unansweredText={unansweredText} open onToggle={bar.close} toggleRef={bar.cardRef} isMobile={isMobile} placement={placement} />
                </div>
            </div>
        );
    }
    return (
        <div className={cn('relative w-full [overflow-anchor:none]', isMobile ? 'pb-4' : 'pb-9')} data-question-sticky="" style={background}>
            <div ref={flowRef} style={{ transform: `translateY(calc(-1 * var(${STICKY_ROW_OFFSET}, 0px)))` }}>
                {card}
            </div>
            {covered ? (
                <div className={cn('absolute inset-x-0 z-10', isMobile ? '-top-2' : '-top-4')} data-turn-sticky-header="" data-question-bar="" style={background}>
                    {barPanel}
                </div>
            ) : null}
        </div>
    );
};
