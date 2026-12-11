
import { z } from 'zod';

import { isAnsweredInCurrentVisit, runtimeFetch } from '@/lib/runtime-fetch';
import { captureRuntimeInstance, subscribeRuntimeEndpointWillChange } from '@/lib/runtime-switch';
import { runBackgroundNetworkTask } from '@/lib/background-network';

const OPENCODE_TRUST_ROUTE = '/api/opencode/trust';
const OPENCODE_TRUST_REQUIRED = 'opencode_trust_required';

const itemSchema = z.object({
  kind: z.enum(['plugin', 'package', 'mcp', 'lsp', 'formatter', 'shell', 'config', 'env', 'file', 'permission']),
  source: z.string(),
  name: z.string(),
  detail: z.string(),
});

const assessmentSchema = z.object({
  directory: z.string(),
  trusted: z.boolean(),
  fingerprint: z.string().nullable(),
  items: z.array(itemSchema),
});

const refusalSchema = z.object({ code: z.literal(OPENCODE_TRUST_REQUIRED), directory: z.string(), error: z.string().trim().min(1).optional().catch(undefined) });

export type OpenCodeTrustItem = z.infer<typeof itemSchema>;
type OpenCodeTrustAssessment = z.infer<typeof assessmentSchema>;

export type OpenCodeTrustChoice = 'trust' | 'skip';
type OpenCodeTrustOutcome = 'saved' | 'failed' | 'changed' | 'skipped';

type PendingOpenCodeTrustRequest = {
  directory: string;
  items: OpenCodeTrustItem[];
  settle: (choice: OpenCodeTrustChoice) => Promise<OpenCodeTrustOutcome>;
};

let pendingRequest: PendingOpenCodeTrustRequest | null = null;
const listeners = new Set<() => void>();
const inFlight = new Map<string, { request: Promise<boolean>; spellings: Set<string>; owners: Map<() => boolean, boolean> }>();
const declined = new Set<string>();
const paused = new Map<string, string>();
let promptQueue: Promise<unknown> = Promise.resolve();
let runtimeGeneration = 0;

const emitChange = (): void => {
  for (const listener of listeners) listener();
};

export const getOpenCodeTrustSnapshot = (): PendingOpenCodeTrustRequest | null => pendingRequest;

export const subscribeOpenCodeTrust = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const settleOpenCodeTrust = (choice: OpenCodeTrustChoice): Promise<OpenCodeTrustOutcome> => (
  pendingRequest ? pendingRequest.settle(choice) : Promise.resolve('skipped')
);

subscribeRuntimeEndpointWillChange(() => {
  runtimeGeneration += 1;
  void pendingRequest?.settle('skip');
  inFlight.clear();
  declined.clear();
  paused.clear();
  promptQueue = Promise.resolve();
  emitChange();
});

export const isOpenCodeTrustPaused = (directory: string | null | undefined): boolean => (
  directory ? paused.has(directory) : false
);

const pauseFolder = (resolved: string, spellings: Iterable<string>): void => {
  paused.set(resolved, resolved);
  for (const spelling of spellings) paused.set(spelling, resolved);
};

export const clearOpenCodeTrustPause = (directory: string): void => {
  const resolved = paused.get(directory);
  if (resolved === undefined) return;
  for (const [spelling, target] of paused) {
    if (target === resolved) paused.delete(spelling);
  }
  emitChange();
};

export const forgetOpenCodeTrustDeclines = (): void => {
  declined.clear();
};

export const readOpenCodeTrustRefusal = async (response: Response): Promise<z.infer<typeof refusalSchema> | null> => {
  if (response.status !== 403) return null;
  try {
    const parsed = refusalSchema.safeParse(await response.clone().json());
    if (isAnsweredInCurrentVisit(response) === false) return null;
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
};

export const openCodeTrustRefusalDirectory = async (response: Response): Promise<string | null> => (await readOpenCodeTrustRefusal(response))?.directory ?? null;

const readAssessment = async (response: Response): Promise<OpenCodeTrustAssessment> => (
  assessmentSchema.parse(await response.json())
);

const fetchAssessment = async (directory: string): Promise<OpenCodeTrustAssessment> => {
  const response = await runtimeFetch(OPENCODE_TRUST_ROUTE, { query: { directory } });
  if (!response.ok) throw new Error(`Folder trust check answered ${response.status}`);
  return readAssessment(response);
};

type TrustAnswer = { kind: 'trusted' } | { kind: 'changed'; assessment: OpenCodeTrustAssessment };

const recordTrust = async (assessment: OpenCodeTrustAssessment): Promise<TrustAnswer> => {
  const response = await runtimeFetch(OPENCODE_TRUST_ROUTE, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ directory: assessment.directory, fingerprint: assessment.fingerprint }),
  });
  if (response.status === 409) return { kind: 'changed', assessment: await readAssessment(response) };
  if (!response.ok) throw new Error(`Saving folder trust answered ${response.status}`);
  return { kind: 'trusted' };
};

const askForTrust = (assessment: OpenCodeTrustAssessment, generation: number, spellings: ReadonlySet<string>): Promise<boolean> => new Promise<boolean>((resolve) => {
  const show = (current: OpenCodeTrustAssessment): void => {
    if (generation !== runtimeGeneration) { resolve(false); return; }
    pendingRequest = {
      directory: current.directory,
      items: current.items,
      settle: async (choice) => {
        if (choice === 'skip') {
          declined.add(`${current.directory}\n${current.fingerprint}`);
          pauseFolder(current.directory, spellings);
          pendingRequest = null;
          emitChange();
          resolve(false);
          return 'skipped';
        }
        let answer: TrustAnswer;
        try {
          answer = await recordTrust(current);
        } catch (error) {
          console.warn('[opencode-trust] Failed to save the answer:', error);
          return 'failed';
        }
        if (generation !== runtimeGeneration) return 'skipped';
        if (answer.kind === 'changed') {
          show(answer.assessment);
          return 'changed';
        }
        pendingRequest = null;
        clearOpenCodeTrustPause(current.directory);
        emitChange();
        resolve(true);
        return 'saved';
      },
    };
    emitChange();
  };
  show(assessment);
});

const alwaysCurrent = () => true;

export const requestOpenCodeTrust = (directory: string, {
  deliberate, background = false, throwOnError = false, alias, isCurrent = alwaysCurrent,
}: { deliberate: boolean; background?: boolean; throwOnError?: boolean; alias?: string; isCurrent?: () => boolean }): Promise<boolean> => {
  const generation = runtimeGeneration;
  const ownsRequest = () => generation === runtimeGeneration && isCurrent();
  if (!ownsRequest()) return Promise.resolve(false);
  const resultForCaller = (request: Promise<boolean>) => request.then(
    (trusted) => ownsRequest() && trusted,
    (error) => {
      if (!ownsRequest()) return false;
      if (throwOnError) throw error;
      console.warn('[opencode-trust] Could not check the folder:', error);
      return false;
    },
  );
  const existing = inFlight.get(directory);
  if (existing) {
    if (alias) existing.spellings.add(alias);
    if (deliberate || !existing.owners.has(isCurrent)) existing.owners.set(isCurrent, deliberate);
    return resultForCaller(existing.request);
  }
  const spellings = new Set([directory, ...(alias ? [alias] : [])]);
  const owners = new Map([[isCurrent, deliberate]]);
  const stillDeclined = (resolved: string): false => {
    if (paused.has(resolved) && [...spellings].some((spelling) => !paused.has(spelling))) {
      pauseFolder(resolved, spellings);
      emitChange();
    }
    return false;
  };
  const currentIntent = () => {
    if (generation !== runtimeGeneration) return null;
    if (owners.size === 1 && owners.has(alwaysCurrent)) return deliberate ? 'deliberate' : 'background';
    let hasBackgroundOwner = false;
    for (const [current, wantsPrompt] of owners) {
      if (!current()) continue;
      if (wantsPrompt) return 'deliberate';
      hasBackgroundOwner = true;
    }
    return hasBackgroundOwner ? 'background' : null;
  };
  const readWhileOwned = () => currentIntent() ? fetchAssessment(directory) : Promise.resolve(null);
  const decisionAfterRead = (assessment: OpenCodeTrustAssessment | null | undefined) => {
    const intent = currentIntent();
    if (!assessment || !intent) return false;
    if (assessment.trusted) {
      clearOpenCodeTrustPause(assessment.directory);
      return true;
    }
    if (intent !== 'deliberate' && declined.has(`${assessment.directory}\n${assessment.fingerprint}`)) return stillDeclined(assessment.directory);
    return assessment;
  };
  const request = (async () => {
    const initial = decisionAfterRead(await (background ? runBackgroundNetworkTask(readWhileOwned) : readWhileOwned()));
    if (initial === false || initial === true) return initial;
    const turn = promptQueue.then(async () => {
      const current = decisionAfterRead(await readWhileOwned());
      return current === false || current === true ? current : askForTrust(current, generation, spellings);
    });
    promptQueue = turn.catch(() => undefined);
    return turn;
  })().finally(() => { if (inFlight.get(directory)?.request === request) inFlight.delete(directory); });
  inFlight.set(directory, { request, spellings, owners });
  return resultForCaller(request);
};

export const isOpenCodeTrustPending = async (directory: string): Promise<boolean> => {
  const isCurrentVisit = captureRuntimeInstance();
  try {
    const assessment = await fetchAssessment(directory);
    if (assessment.trusted && isCurrentVisit()) clearOpenCodeTrustPause(assessment.directory);
    return !assessment.trusted;
  } catch {
    return false;
  }
};

const DELIBERATE_ACTION = /\/api\/(?:session|(?:experimental\/)?session\/[^/]+\/(?:prompt|command|shell|skill|move))$/;

export const isDeliberateOpenCodeRequest = (method: string, pathname: string): boolean => (
  method === 'POST' && DELIBERATE_ACTION.test(pathname.replace(/\/+$/, ''))
);
