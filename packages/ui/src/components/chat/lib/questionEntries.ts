import { z } from 'zod';

import { classifyQuestionToolError, QUESTION_DISMISSED_ERROR } from '@/sync/recoverable-questions';
import type { ChatMessageEntry } from './turns/types';
import { buildTurnWindowModel, type TurnWindowModel } from './turns/windowTurns';
import { isQuestionTool } from '@/lib/opencode/tools';
import type { Part, ToolInput } from '@/lib/opencode/model';
import { recordedAnswers } from '../message/parts/toolRow/questionOutput';

export interface QuestionOption {
    label: string;
    description?: string;
}

interface QuestionAsked {
    header?: string;
    question: string;
    options: QuestionOption[];
    multiple: boolean;
}

export interface QuestionAnswerEntry {
    partId: string;
    toolPartId: string;
    messageId: string;
    header?: string;
    question: string;
    options: QuestionOption[];
    multiple: boolean;
    answer: string | null;
    picks: string[] | null;
    pending: boolean;
}

interface QuestionAnswerPair {
    question: string;
    answer: string;
}

const questionOptionSchema = z.object({
    label: z.string().trim().min(1),
    description: z.string().trim().optional(),
});

const questionAskedSchema = z.object({
    header: z.string().trim().optional(),
    question: z.string().trim().min(1),
    options: z.array(questionOptionSchema).optional(),
    multiple: z.boolean().optional(),
});

const questionInputSchema = z.object({
    questions: z.array(questionAskedSchema),
});

export const readQuestionInput = (input: ToolInput | undefined): QuestionAsked[] => {
    const parsed = questionInputSchema.safeParse(input);
    if (!parsed.success) return [];
    return parsed.data.questions.map((question) => ({
        header: question.header || undefined,
        question: question.question,
        options: (question.options ?? []).map((option) => (
            option.description ? { label: option.label, description: option.description } : { label: option.label }
        )),
        multiple: question.multiple === true,
    }));
};

const unescapeQuoted = (value: string): string => value.replace(/\\(["\\])/g, '$1');

const RECOMMENDATION_SUFFIX = ' (Recommended)';
export const withoutRecommendation = (value: string): string => (
    value.endsWith(RECOMMENDATION_SUFFIX)
        ? value.slice(0, -RECOMMENDATION_SUFFIX.length)
        : value
);

export const withoutRecommendationPicks = (value: string): string => (
    value.split(/\s*,\s*/).map(withoutRecommendation).join(', ')
);

export const parseQuestionAnswers = (output: string): QuestionAnswerPair[] | null => {
    const match = output.match(/^User has answered your questions:\s*(.+?)\.\s*You can now/s);
    if (!match) return null;

    const pairs: QuestionAnswerPair[] = [];
    const pairRegex = /"((?:[^"\\]|\\.)*)"="((?:[^"\\]|\\.)*)"/g;
    let pairMatch: RegExpExecArray | null;
    while ((pairMatch = pairRegex.exec(match[1])) !== null) {
        pairs.push({
            question: unescapeQuoted(pairMatch[1]),
            answer: unescapeQuoted(pairMatch[2]),
        });
    }
    return pairs.length > 0 ? pairs : null;
};

const answerForQuestion = (
    question: string,
    index: number,
    answers: QuestionAnswerPair[],
): string | null => {
    const indexed = answers[index];
    if (indexed && indexed.question === question) return indexed.answer;
    const exact = answers.find((pair) => pair.question === question);
    if (exact) return exact.answer;
    return indexed?.answer ?? null;
};

export const questionEntriesForPart = (part: Part, messageId: string): QuestionAnswerEntry[] => {
    if (part.type !== 'tool' || !isQuestionTool(part.tool)) return [];

    const state = part.state;
    const asked = readQuestionInput(state.input);
    const completed = state.status === 'completed';
    const answers = completed ? parseQuestionAnswers(state.output) ?? [] : [];
    const recorded = completed ? recordedAnswers(state.metadata) : null;
    const picksOf = recorded && recorded.length === asked.length ? recorded : null;
    const pending = state.status === 'pending' || state.status === 'running';

    if (asked.length === 0) {
        return answers.map((pair, index) => ({
            partId: `${part.id}:${index}`,
            toolPartId: part.id,
            messageId,
            question: pair.question,
            options: [],
            multiple: false,
            answer: pair.answer,
            picks: null,
            pending: false,
        }));
    }

    return asked.map((question, index) => {
        const picks = picksOf?.[index].filter((pick) => pick.length > 0) ?? [];
        return {
            partId: `${part.id}:${index}`,
            toolPartId: part.id,
            messageId,
            header: question.header,
            question: question.question,
            options: question.options,
            multiple: question.multiple,
            answer: picks.length > 0 ? picks.join(', ') : answerForQuestion(question.question, index, answers),
            picks: picks.length > 0 ? picks : null,
            pending,
        };
    });
};

type QuestionCardState = 'answered' | 'waiting' | 'dismissed' | 'stopped';

export const questionCardState = (part: Part): QuestionCardState | null => {
    if (part.type !== 'tool' || !isQuestionTool(part.tool)) return null;
    const state = part.state;
    if (state.status === 'pending' || state.status === 'running') return 'waiting';
    if (state.status === 'completed') return 'answered';
    if (state.errorSource !== 'local' && state.error === QUESTION_DISMISSED_ERROR) return 'dismissed';
    const outcome = classifyQuestionToolError(state.error, state.errorType, state.errorSource === 'local');
    return outcome === 'dismissed' ? 'dismissed' : 'stopped';
};

export const isAnsweredQuestionPart = (part: Part): boolean => questionCardState(part) === 'answered';

export const questionPartSuppressed = (part: Part, questionsInChat: boolean): boolean => (
    questionsInChat && questionCardState(part) === 'waiting'
);

export type UnansweredQuestionState = Exclude<QuestionCardState, 'answered'>;

export const unansweredQuestionState = (
    entry: QuestionAnswerEntry,
    callState: QuestionCardState,
): UnansweredQuestionState => {
    if (entry.pending || callState === 'waiting') return 'waiting';
    return callState === 'stopped' ? 'stopped' : 'dismissed';
};

type QuestionStateKey =
    | 'chat.toolPart.awaitingResponse'
    | 'chat.questionCard.notAnswered'
    | 'chat.questionCard.stoppedBeforeAnswer';

export const questionStateKey = (state: UnansweredQuestionState): QuestionStateKey => (
    state === 'waiting'
        ? 'chat.toolPart.awaitingResponse'
        : state === 'dismissed'
            ? 'chat.questionCard.notAnswered'
            : 'chat.questionCard.stoppedBeforeAnswer'
);

const parseJoinedLabels = (reply: string, labels: readonly string[]): string[] | null => {
    const candidates = [...new Set(labels)].sort((a, b) => b.length - a.length);
    const walk = (rest: string): string[] | null => {
        if (rest.length === 0) return [];
        for (const label of candidates) {
            if (!rest.startsWith(label)) continue;
            const after = rest.slice(label.length);
            if (after.length === 0) return [label];
            if (!after.startsWith(', ')) continue;
            const tail = walk(after.slice(2));
            if (tail) return [label, ...tail];
        }
        return null;
    };
    return walk(reply);
};

interface AnswerChoices {
    chosen: Set<string>;
    other: string;
}

const readChoices = (
    options: readonly QuestionOption[],
    answer: string | null,
    multiple: boolean,
): AnswerChoices => {
    const chosen = new Set<string>();
    const trimmed = answer?.trim() ?? '';
    if (!trimmed) return { chosen, other: '' };

    const labels = options.map((option) => option.label);
    const bare = withoutRecommendation(trimmed);
    const exact = labels.find((label) => label === trimmed || label === bare);
    if (exact) {
        chosen.add(exact);
        return { chosen, other: '' };
    }
    if (!multiple) return { chosen, other: bare };

    const parsed = parseJoinedLabels(bare, labels) ?? parseJoinedLabels(trimmed, labels);
    if (parsed) {
        for (const label of parsed) chosen.add(label);
        return { chosen, other: '' };
    }

    const others: string[] = [];
    for (const segment of trimmed.split(/\s*,\s*/).map((part) => part.trim())) {
        const label = labels.find((candidate) => candidate === segment || candidate === withoutRecommendation(segment));
        if (label) chosen.add(label);
        else others.push(withoutRecommendation(segment));
    }
    return {
        chosen: new Set(labels.filter((label) => chosen.has(label))),
        other: chosen.size > 0 ? others.join(', ') : withoutRecommendationPicks(trimmed),
    };
};

export const answerChoices = (entry: QuestionAnswerEntry): AnswerChoices => {
    if (!entry.picks) return readChoices(entry.options, entry.answer, entry.multiple);
    const labels = entry.options.map((option) => option.label);
    const chosen = new Set<string>();
    const others: string[] = [];
    for (const pick of entry.picks) {
        const label = labels.find((candidate) => candidate === pick || candidate === withoutRecommendation(pick));
        if (label) chosen.add(label);
        else others.push(pick);
    }
    return { chosen, other: others.join(', ') };
};

const turnIdForMessageIndex = (model: TurnWindowModel, index: number): string | null => {
    let turnId: string | null = null;
    for (let position = 0; position < model.turnMessageStartIndexes.length; position += 1) {
        if (model.turnMessageStartIndexes[position] > index) break;
        turnId = model.turnIds[position] ?? turnId;
    }
    return turnId;
};

const turnQuestionEntriesCache = new WeakMap<Part, { parts: readonly Part[]; entries: QuestionAnswerEntry[] }>();

const entriesForQuestionParts = (parts: readonly Part[]): QuestionAnswerEntry[] => {
    const first = parts[0];
    if (!first) return [];
    const cached = turnQuestionEntriesCache.get(first);
    if (cached && cached.parts.length === parts.length && cached.parts.every((part, index) => part === parts[index])) {
        return cached.entries;
    }
    const entries: QuestionAnswerEntry[] = [];
    for (const part of parts) {
        entries.push(...questionEntriesForPart(part, part.messageID).filter((entry) => entry.answer !== null));
    }
    turnQuestionEntriesCache.set(first, { parts: [...parts], entries });
    return entries;
};

export const buildQuestionEntriesByTurnId = (
    messages: readonly ChatMessageEntry[],
): Map<string, QuestionAnswerEntry[]> => {
    const model = buildTurnWindowModel([...messages]);
    const partsByTurn = new Map<string, Part[]>();
    messages.forEach((message, index) => {
        if (message.info.role !== 'assistant') return;
        const turnId = turnIdForMessageIndex(model, index);
        if (!turnId) return;
        for (const part of message.parts) {
            if (part.type !== 'tool' || !isQuestionTool(part.tool)) continue;
            const parts = partsByTurn.get(turnId) ?? [];
            parts.push(part);
            partsByTurn.set(turnId, parts);
        }
    });
    const byTurn = new Map<string, QuestionAnswerEntry[]>();
    for (const [turnId, parts] of partsByTurn) {
        const entries = entriesForQuestionParts(parts);
        if (entries.length > 0) byTurn.set(turnId, entries);
    }
    return byTurn;
};

export const isPromptSelectorTurn = (
    turnId: string,
    previewsByTurnId: ReadonlyMap<string, readonly unknown[]>,
    questionsByTurnId: ReadonlyMap<string, readonly unknown[]>,
): boolean =>
    previewsByTurnId.has(turnId) || (questionsByTurnId.get(turnId)?.length ?? 0) > 0;

export const questionSentence = (question: string): string => {
    const text = question.replace(/\s+/g, ' ').trim();
    const sentences = text.split(/(?<=[.?!][)\]"'”’]*)\s+/);
    for (let index = sentences.length - 1; index >= 0; index -= 1) {
        if (sentences[index].endsWith('?')) return sentences[index];
    }
    return text;
};
