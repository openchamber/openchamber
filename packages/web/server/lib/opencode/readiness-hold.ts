import { recordStartupPerformance } from '../diagnostics/startup-performance.js';
import { markHeldPrompt } from './prompt-delivery.js';
import type { NextFunction, Request, Response } from '../shared/http-contracts.js';
import type { OpenCodeLifecycleState } from './lifecycle.js';

type ReadinessState = Pick<OpenCodeLifecycleState, 'openCodePort' | 'isOpenCodeReady' | 'openCodeNotReadySince' | 'isRestartingOpenCode'>;

const READINESS_HOLD_POLL_MS = 75;
const READINESS_HOLD_MAX_MS = 6000;
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const classifyReadinessRoute = (requestPath: string) => {
  if (/^\/session\/[^/]+\/message(?:\/|$)/.test(requestPath)) return 'session-messages';
  if (requestPath === '/session' || requestPath.startsWith('/session/')) return 'session';
  if (requestPath === '/event') return 'events';
  return 'other';
};

export const createReadinessHold = ({ getRuntime, readyGraceMs }: { getRuntime: () => ReadinessState; readyGraceMs: number }) => {
  const isStillWaiting = (runtimeState: ReadinessState) => {
    const waitElapsed = runtimeState.openCodeNotReadySince === 0 ? 0 : Date.now() - runtimeState.openCodeNotReadySince;
    return (
      (!runtimeState.isOpenCodeReady && (runtimeState.openCodeNotReadySince === 0 || waitElapsed < readyGraceMs)) ||
      runtimeState.isRestartingOpenCode ||
      !runtimeState.openCodePort
    );
  };

  return async (req: Request, res: Response, next: NextFunction) => {
    if (
      req.path.startsWith('/themes/custom') ||
      req.path.startsWith('/push') ||
      req.path.startsWith('/config/agents') ||
      req.path.startsWith('/config/opencode-resolution') ||
      req.path.startsWith('/config/settings') ||
      req.path.startsWith('/config/skills') ||
      req.path === '/config/reload' ||
      req.path === '/health'
    ) {
      return next();
    }

    if (!isStillWaiting(getRuntime())) {
      return next();
    }

    const holdStartedAt = performance.now();
    const routeClass = classifyReadinessRoute(req.path);
    const deadline = Date.now() + Math.min(readyGraceMs, READINESS_HOLD_MAX_MS);
    while (Date.now() < deadline) {
      if (res.writableEnded || req.aborted) {
        recordStartupPerformance('proxy.readiness-hold', {
          durationMs: performance.now() - holdStartedAt,
          outcome: 'aborted',
          routeClass,
        });
        return;
      }
      await sleep(READINESS_HOLD_POLL_MS);
      if (!isStillWaiting(getRuntime())) {
        recordStartupPerformance('proxy.readiness-hold', {
          durationMs: performance.now() - holdStartedAt,
          outcome: 'ready',
          routeClass,
        });
        return next();
      }
    }

    recordStartupPerformance('proxy.readiness-hold', {
      durationMs: performance.now() - holdStartedAt,
      outcome: 'timeout',
      routeClass,
    });
    if (!res.headersSent) {
      markHeldPrompt(req, res).status(503).json({
        error: 'OpenCode is restarting',
        restarting: true,
      });
    }
  };
};
