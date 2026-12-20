import { answeredQuestionKey, type LeadQuestion } from '@/lib/sessionLead';

export type QuestionDraft = { pick?: string; note: string; noteOpen?: boolean; noteOnly?: boolean };

export const isDecided = (draft: QuestionDraft | undefined): boolean => draft?.pick !== undefined || draft?.noteOnly === true;

export type DigestDraft = {
  answers: ReadonlyMap<string, QuestionDraft>;
  suggestions: ReadonlyMap<string, boolean>;
  sentAnswers: ReadonlySet<string>;
  sentSuggestions: ReadonlyMap<string, boolean>;
};

export const EMPTY_DIGEST_DRAFT: DigestDraft = { answers: new Map(), suggestions: new Map(), sentAnswers: new Set(), sentSuggestions: new Map() };

const keepMatchingKeys = <V>(map: ReadonlyMap<string, V>, keys: ReadonlySet<string>) => new Map([...map].filter(([key]) => keys.has(key)));

export const keepDigestItems = (draft: DigestDraft, questions: readonly LeadQuestion[], suggestions: readonly string[]): DigestDraft => {
  const cards = new Set(questions.map(answeredQuestionKey));
  const items = new Set(suggestions);
  const stale = [...draft.answers.keys(), ...draft.sentAnswers].some((key) => !cards.has(key))
    || [...draft.suggestions.keys(), ...draft.sentSuggestions.keys()].some((item) => !items.has(item));
  if (!stale) return draft;
  return {
    answers: keepMatchingKeys(draft.answers, cards),
    suggestions: keepMatchingKeys(draft.suggestions, items),
    sentAnswers: new Set([...draft.sentAnswers].filter((key) => cards.has(key))),
    sentSuggestions: keepMatchingKeys(draft.sentSuggestions, items),
  };
};

export const sendsOnLastChoice = (
  draft: Pick<DigestDraft, 'answers' | 'suggestions'>,
  openCards: readonly string[],
  openSuggestions: readonly string[],
): boolean => openCards.every((key) => isDecided(draft.answers.get(key)))
  && openSuggestions.every((item) => draft.suggestions.has(item));
