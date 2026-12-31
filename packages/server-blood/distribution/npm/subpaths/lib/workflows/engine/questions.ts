import { binding } from '../../../native.js';
import { OpenChamberControlError } from '../../openchamber-control/error.js';
import { asNonEmptyString, isString } from '../../shared/guards.js';
import { contentHash } from '../agent-call.js';
import type * as API from '../../../../contracts/lib/workflows/engine/questions.js';
import type { WorkflowAnswerValue } from '../../../../contracts/lib/workflows/contracts.js';
import type { WorkflowQuestion, WorkflowRun } from '../store.js';

const PREFIX = 'workflow:';
const takeAnswered = binding<(run: WorkflowRun, field: 'questions', key: string, remove: true) => WorkflowQuestion | undefined>('workflowRun.carried');
const check = binding<(question: WorkflowQuestion, choice: string | null, note: string) => WorkflowAnswerValue | string>('workflowRun.answer');

export const askKey: typeof API.askKey = ({ question, choices, occurrence }) => `ask-${contentHash([question, choices])}-${occurrence}`;
export const questionPageId: typeof API.questionPageId = (run, key) => `${PREFIX}${run.origin === 'panel' ? 'panel:' : ''}${run.id}:${key}`;
export const isWorkflowQuestionPageId: typeof API.isWorkflowQuestionPageId = id => id.startsWith(PREFIX);
export const readQuestionAnswer: typeof API.readQuestionAnswer = (question, input) => {
  const value = check(question, asNonEmptyString(input.choice), isString(input.note) ? input.note.trim() : '');
  if (isString(value)) throw new OpenChamberControlError(value, 400);
  return value;
};
const answerOf = ({ answer }: WorkflowQuestion): WorkflowAnswerValue => ({ choice: answer?.choice ?? null, note: answer?.note ?? '' });

export const createWorkflowQuestions: typeof API.createWorkflowQuestions = ({ persist, announce, log, now, onQuestionChange }) => {
  const show = (run: WorkflowRun, question: WorkflowQuestion, restored: boolean) => onQuestionChange({
    type: 'waiting', sessionId: run.parentSessionId, callId: questionPageId(run, question.key),
    title: question.question, directory: run.directory, restored,
  });
  const hide = (run: WorkflowRun, { key }: WorkflowQuestion) =>
    onQuestionChange({ type: 'settled', sessionId: run.parentSessionId, callId: questionPageId(run, key) });
  const open = (run: WorkflowRun) => run.questions.filter(question => !question.answer);
  return {
    async ask(run, execution, call, onWait) {
      const key = askKey(call);
      let record = run.questions.find(question => question.key === key);
      if (record?.answer) return answerOf(record);
      const restored = record !== undefined;
      if (!record) {
        const reused = takeAnswered(run, 'questions', key, true);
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
      return new Promise(resolve => {
        execution.askWaiters.set(key, resolve);
        onWait();
      });
    },
    async answer(run, key, input, wake) {
      const question = run.questions.find(item => item.key === key);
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
    },
    showOpen(run) { for (const question of open(run)) show(run, question, true); },
    hideOpen(run) { for (const question of open(run)) hide(run, question); },
  };
};
