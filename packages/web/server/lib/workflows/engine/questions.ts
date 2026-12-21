import { OpenChamberControlError } from '../../openchamber-control/error.js';
import { asNonEmptyString, isString } from '../../shared/guards.js';
import { contentHash } from '../agent-call.js';
import type { Execution, WorkflowAnswerValue, WorkflowQuestionChange } from '../contracts.js';
import type { WorkflowAskCall } from '../sandbox.js';
import type { WorkflowQuestion, WorkflowRun } from '../store.js';

const MAX_NOTE_LENGTH = 5_000;
const QUESTION_PAGE_PREFIX = 'workflow:';

export const askKey = ({ question, choices, occurrence }: WorkflowAskCall) => `ask-${contentHash([question, choices])}-${occurrence}`;

export const questionPageId = (run: Pick<WorkflowRun, 'id' | 'origin'>, key: string) => `${QUESTION_PAGE_PREFIX}${run.origin === 'panel' ? 'panel:' : ''}${run.id}:${key}`;
export const isWorkflowQuestionPageId = (id: string) => id.startsWith(QUESTION_PAGE_PREFIX);

const answerOf = (question: WorkflowQuestion): WorkflowAnswerValue => ({ choice: question.answer?.choice ?? null, note: question.answer?.note ?? '' });

export const readQuestionAnswer = (question: WorkflowQuestion, input: { choice?: unknown; note?: unknown }): WorkflowAnswerValue => {
  const note = isString(input.note) ? String(input.note).trim() : '';
  if (note.length > MAX_NOTE_LENGTH) throw new OpenChamberControlError(`The note is ${note.length} characters; the limit is ${MAX_NOTE_LENGTH}`, 400);
  const choice = asNonEmptyString(input.choice)?.trim() ?? null;
  if (question.choices) {
    if (choice !== null && !question.choices.includes(choice)) throw new OpenChamberControlError('choice must be one of the question\'s choices', 400);
    if (choice === null && !note) throw new OpenChamberControlError('Pick a choice or write a note', 400);
  } else {
    if (choice !== null) throw new OpenChamberControlError('This question has no choices; answer it with a note', 400);
    if (!note) throw new OpenChamberControlError('Write an answer', 400);
  }
  return { choice, note };
};

interface QuestionsOptions {
  persist: (run: WorkflowRun, options?: { immediate?: boolean }) => Promise<void>;
  announce: (run: WorkflowRun) => void;
  log: (run: WorkflowRun, message: string) => void;
  now: () => number;
  onQuestionChange: (change: WorkflowQuestionChange) => void;
}

export const createWorkflowQuestions = ({ persist, announce, log, now, onQuestionChange }: QuestionsOptions) => {
  const show = (run: WorkflowRun, question: WorkflowQuestion, restored: boolean) => onQuestionChange({
    type: 'waiting',
    sessionId: run.parentSessionId,
    callId: questionPageId(run, question.key),
    title: question.question,
    directory: run.directory,
    restored,
  });

  const hide = (run: WorkflowRun, question: WorkflowQuestion) => onQuestionChange({
    type: 'settled',
    sessionId: run.parentSessionId,
    callId: questionPageId(run, question.key),
  });

  const takeCarried = (run: WorkflowRun, key: string) => {
    const carried = run.carried?.questions ?? [];
    const index = carried.findIndex((question) => question.key === key && question.answer);
    return index === -1 ? undefined : carried.splice(index, 1)[0];
  };

  const ask = async (run: WorkflowRun, execution: Execution, call: WorkflowAskCall, onWait: () => void): Promise<WorkflowAnswerValue> => {
    const key = askKey(call);
    let record = run.questions.find((question) => question.key === key);
    if (record?.answer) return answerOf(record);
    const restored = Boolean(record);
    if (!record) {
      const reused = takeCarried(run, key);
      if (reused) {
        run.questions.push({ ...reused, phase: call.phase ?? reused.phase, replayed: true });
        announce(run);
        return answerOf(reused);
      }
      record = { key, question: call.question, choices: call.choices, phase: call.phase, askedAt: now() };
      run.questions.push(record);
      log(run, `Waiting for an answer: ${call.question}`);
      await persist(run, { immediate: true });
    }
    show(run, record, restored);
    return new Promise((resolve) => {
      execution.askWaiters.set(key, resolve);
      onWait();
    });
  };

  const answer = async (run: WorkflowRun, key: string, input: { choice?: unknown; note?: unknown }, wake: boolean) => {
    const question = run.questions.find((candidate) => candidate.key === key);
    if (!question) throw new OpenChamberControlError(`No question ${key} in run ${run.id}`, 404);
    if (question.answer) throw new OpenChamberControlError('The question is already answered', 409);
    const value = readQuestionAnswer(question, input);
    question.answer = value;
    question.answeredAt = now();
    if (wake) run.wakePending = true;
    try {
      await persist(run, { immediate: true });
    } catch (error) {
      delete question.answer;
      delete question.answeredAt;
      delete run.wakePending;
      throw error;
    }
    hide(run, question);
    log(run, `Answered: ${question.question}`);
    return value;
  };

  const showOpen = (run: WorkflowRun) => {
    for (const question of run.questions) if (!question.answer) show(run, question, true);
  };

  const hideOpen = (run: WorkflowRun) => {
    for (const question of run.questions) if (!question.answer) hide(run, question);
  };

  return { ask, answer, showOpen, hideOpen };
};
