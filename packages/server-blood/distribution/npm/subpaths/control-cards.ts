import { binding } from './native.js';
import { OpenChamberControlError, controlErrorFields } from './lib/openchamber-control/error.js';
import type * as API from '../contracts/lib/openchamber-control/render-page.js';

type Channel = ReturnType<typeof API.createPageAnswers>;
type Ack = Awaited<ReturnType<Channel['waitForDrawAck']>>;
type Ids = { sessionId: string; callId: string };
const ids = binding<(error: typeof OpenChamberControlError, input: API.PageAnswerInput, required: boolean) => Ids>('control.cardIds');
export const cardIds = (input: API.PageAnswerInput, required = false) => ids(OpenChamberControlError, input, required);
const parse = binding<(error: typeof OpenChamberControlError, input: API.PageAnswerInput) => API.ReadPageAnswerResult>('control.pageAnswer');
export const readPageAnswer: typeof API.readPageAnswer = (input = {}) => parse(OpenChamberControlError, input);
export const isAgentPrompt = binding<typeof API.isAgentPrompt>('control.agentPrompt');
export const cardKey = (session: string, call: string) => `${session}\0${call}`;

export const createPageAnswers: typeof API.createPageAnswers = ({ onWaitChange } = {}) => {
  const answers = new Map<string, (answer: API.PageAnswer) => void>();
  const draws = new Map<string, (ack: Ack) => void>();
  const announce = (change: API.PageWaitChange) => {
    try { onWaitChange?.(change); }
    catch (error) { console.warn('[render.page] wait listener failed:', controlErrorFields(error)?.message ?? error); }
  };
  const wait: Channel['wait'] = ({ sessionId, callId, title, directory, signal }) => new Promise((resolve, reject) => {
    const key = cardKey(sessionId, callId);
    if (answers.has(key)) throw new OpenChamberControlError('This call already shows a page that waits for an answer', 409);
    const settle = () => {
      if (answers.delete(key)) announce({ type: 'settled', sessionId, callId });
    };
    const abort = () => {
      settle();
      reject(new OpenChamberControlError('The page stopped waiting before the user answered', 499));
    };
    if (signal?.aborted) return abort();
    signal?.addEventListener('abort', abort, { once: true });
    answers.set(key, answer => {
      signal?.removeEventListener('abort', abort);
      settle();
      resolve(answer);
    });
    announce({ type: 'waiting', sessionId, callId, title, directory: directory || null });
  });
  const waitForDrawAck: Channel['waitForDrawAck'] = ({ sessionId, callId, signal, onAccepted }) => new Promise(resolve => {
    const key = cardKey(sessionId, callId);
    if (signal?.aborted || draws.has(key)) return resolve({ result: 'unconfirmed' });
    const abort = () => settle({ result: 'unconfirmed' });
    const timer = setTimeout(abort, 3000).unref();
    function settle(ack: Ack) {
      draws.delete(key);
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      resolve(ack);
    }
    draws.set(key, settle);
    signal?.addEventListener('abort', abort, { once: true });
    onAccepted?.();
  });
  return {
    wait, waitForDrawAck,
    isWaiting: (session, call) => answers.has(cardKey(session, call)),
    answer(input = {}) {
      if (input.drawn === true) {
        const { sessionId, callId } = cardIds(input);
        const ack = draws.get(cardKey(sessionId, callId));
        ack?.({ result: 'drawn' });
        return { drawn: Boolean(ack) };
      }
      const { sessionId, callId, answer } = readPageAnswer(input);
      const key = cardKey(sessionId, callId);
      const settle = answers.get(key);
      const ack = draws.get(key);
      if (settle) settle(answer);
      else if (ack && answer.reason === 'ui-not-drawn') ack({ result: 'not-drawn', errors: answer.errors });
      else throw new OpenChamberControlError('This page is no longer waiting for an answer', 404);
      return { answered: answer.answered };
    },
    release(sessionId) {
      const prefix = cardKey(sessionId, '');
      for (const key of answers.keys()) {
        if (key.startsWith(prefix) && answers.delete(key)) announce({ type: 'settled', sessionId, callId: key.slice(prefix.length) });
      }
      for (const [key, resolve] of draws) if (key.startsWith(prefix)) resolve({ result: 'unconfirmed' });
    },
  };
};
