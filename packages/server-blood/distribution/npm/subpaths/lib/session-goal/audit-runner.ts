import { hasProperties, isString } from '../shared/object-guards.js';
import { buildJevAuditRequest, decideProgress, readJevAnswers, readSmallModelAnswers, smallModelAuditRequest } from './audit.js';
import type { createGoalAudit as Create } from '../../../contracts/lib/session-goal/audit-runner.js';
import type { GeneratedTextResult } from '../../../contracts/lib/small-model/index.js';
import type { AuditScores } from './audit.js';
export type * from '../../../contracts/lib/session-goal/audit-runner.js';

type Result = {
  scores: AuditScores;
  evaluationProviderID: GeneratedTextResult['providerID'];
  evaluationModelID: GeneratedTextResult['modelID'];
};
type Request = Parameters<ReturnType<typeof Create>>[0];
type Context = Request & { signal: AbortSignal; remaining: () => number | undefined };

export const createGoalAudit: typeof Create = ({
  classifierEndpoint, getAuditTimeoutMs, getChecker, getSmallModelService, jev,
}) => {
  async function endpoint(signal: AbortSignal) {
    if (signal.aborted) return null;
    let wake: (value: null) => void;
    const stop = new Promise<null>(resolve => { wake = resolve; });
    const cancel = () => wake(null);
    signal.addEventListener('abort', cancel, { once: true });
    try { return await Promise.race([classifierEndpoint(), stop]); }
    finally { signal.removeEventListener('abort', cancel); }
  }
  async function classify({ objective, assistantText, lastAssistantInfo, signal, remaining }: Context): Promise<Result | null> {
    try {
      const target = await endpoint(signal);
      const timeoutMs = remaining();
      if (!target || !jev || signal.aborted || timeoutMs === 0) return null;
      const request = buildJevAuditRequest({ objective, answer: assistantText });
      const response = await jev.ask(request, target, { timeoutMs, signal });
      if (signal.aborted) return null;
      const scores = readJevAnswers(response.answers);
      if (scores) return { scores, evaluationProviderID: '', evaluationModelID: target.model };
      console.warn('[session-goal] progress check: Jev left a question unanswered', { sessionId: lastAssistantInfo?.sessionID ?? null });
    } catch (error) {
      if (!signal.aborted) console.warn('[session-goal] progress check: Jev failed:', (hasProperties(error) && error.message) || error);
    }
    return null;
  }
  async function small({ objective, assistantText, directory, lastAssistantInfo, remaining, signal }: Context): Promise<Result | null> {
    let service;
    try { service = await getSmallModelService(); } catch { return null; }
    try {
      const timeoutMs = remaining();
      if (signal.aborted || timeoutMs === 0) return null;
      const result = await service.generateSmallModelText({
        ...smallModelAuditRequest({ objective, answer: assistantText }), directory, signal, timeoutMs,
        preferredProviderID: isString(lastAssistantInfo.providerID) ? lastAssistantInfo.providerID : undefined,
        preferredModelID: isString(lastAssistantInfo.modelID) ? lastAssistantInfo.modelID : undefined,
      });
      if (signal.aborted) return null;
      const scores = readSmallModelAnswers(result?.text);
      if (scores) return { scores, evaluationProviderID: result.providerID, evaluationModelID: result.modelID };
      console.warn('[session-goal] progress check: small model reply is not the asked-for JSON', {
        sessionId: lastAssistantInfo?.sessionID ?? null, provider: result?.providerID ?? null,
        model: result?.modelID ?? null, outputChars: String(result?.text ?? '').length,
      });
    } catch (error) {
      if (!signal.aborted && Number(hasProperties(error) ? error.statusCode : undefined) !== 404) {
        console.warn('[session-goal] progress check: small model failed:', (hasProperties(error) && error.message) || error);
      }
    }
    return null;
  }
  return async request => {
    const timeout = getAuditTimeoutMs();
    const deadline = timeout === undefined ? undefined : performance.now() + timeout;
    const remaining = () => deadline === undefined ? undefined : Math.max(0, Math.ceil(deadline - performance.now()));
    const controller = new AbortController();
    const signal = AbortSignal.any([request.lifecycle, controller.signal]);
    const timer = timeout === undefined ? undefined : setTimeout(() => controller.abort(), timeout).unref();
    const context = { ...request, signal, remaining };
    try {
      let result = getChecker() === 'classifier' ? await classify(context) : null;
      if (!result && !signal.aborted && remaining() !== 0) result = await small(context);
      if (!result || signal.aborted || remaining() === 0) return null;
      const { scores, evaluationProviderID, evaluationModelID } = result;
      const verdict = decideProgress(scores);
      console.log('[session-goal:diagnostic] progress check', {
        sessionId: request.lastAssistantInfo?.sessionID ?? null, model: evaluationModelID || null, scores, verdict,
      });
      return { verdict, evaluationProviderID, evaluationModelID };
    } finally { clearTimeout(timer); }
  };
};
