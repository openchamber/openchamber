import { setTimeout as sleep } from 'node:timers/promises';
import { binding } from '../../native.js';
import { recordStartupPerformance } from '../diagnostics/startup-performance.js';
import { markHeldPrompt } from './prompt-delivery.js';
import type { createReadinessHold as Create } from '../../../contracts/lib/opencode/readiness-hold.js';

type State = ReturnType<Parameters<typeof Create>[0]['getRuntime']>;
const hold = binding<{
  (path: string, message: RegExp): 'session-messages' | 'session' | 'events' | 'other' | null;
  (state: State, now: number, grace: number): boolean;
}>('core.serverWaiting');
export const createReadinessHold: typeof Create = ({ getRuntime, readyGraceMs }) => async (req, res, next) => {
  const routeClass = hold(req.path, /^\/session\/[^/]+\/message(?:\/|$)/);
  if (!routeClass || !hold(getRuntime(), Date.now(), readyGraceMs)) return next();
  const start = performance.now();
  const finish = (outcome: 'aborted' | 'ready' | 'timeout') => recordStartupPerformance('proxy.readiness-hold', {
    durationMs: performance.now() - start, outcome, routeClass,
  });
  const deadline = Date.now() + Math.min(readyGraceMs, 6000);
  while (Date.now() < deadline) {
    if (res.writableEnded || req.aborted) return finish('aborted');
    await sleep(75);
    if (!hold(getRuntime(), Date.now(), readyGraceMs)) {
      finish('ready');
      return next();
    }
  }
  finish('timeout');
  if (!res.headersSent) {
    markHeldPrompt({ method: req.method ?? '', originalUrl: req.originalUrl ?? '' }, res);
    res.status(503).json({ error: 'OpenCode is restarting', restarting: true });
  }
};
