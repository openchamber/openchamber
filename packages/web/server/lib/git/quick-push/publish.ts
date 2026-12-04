import {
  QuickPushPublishError,
  type QuickPushPublishAuthority,
  type QuickPushPublishOutcome,
  type QuickPushPublishRequest,
  type QuickPushPublishState,
  type QuickPushPushTarget,
} from './types.js';

export interface QuickPushPublishPlan {
  operationId: string;
  internalPlan: {
    sourceSha?: string;
    target: {
      sourceRef?: string;
      destinationRef?: string;
      configureUpstream?: boolean;
    };
  };
}

export interface QuickPushPublishTerminal {
  state: string;
  error?: {
    code?: string;
    message?: string;
  };
}

export interface QuickPushPublishDeps {
  plan: (request: QuickPushPublishRequest) => Promise<QuickPushPublishPlan>;
  execute: (operationId: string) => Promise<QuickPushPublishTerminal>;
}

export interface QuickPushPublishInput {
  directory: string;
  localBranch: string;
  target: QuickPushPushTarget;
  expectedHead: string;
  authority: QuickPushPublishAuthority;
}

const isPublishState = (state: string): state is QuickPushPublishState => (
  state === 'succeeded'
  || state === 'failed'
  || state === 'partial'
  || state === 'conflicted'
  || state === 'cancelled'
  || state === 'outcome-unknown'
);

const buildQuickPushPublishRequest = (
  input: QuickPushPublishInput,
  sourceRef: string,
  destinationRef: string,
): QuickPushPublishRequest => ({
  operation: 'push',
  directory: input.directory,
  repositoryId: input.authority.repositoryId,
  bindingRevision: input.authority.bindingRevision,
  configRevision: input.authority.configRevision,
  remote: {
    name: input.authority.remote.name,
    endpoint: {
      displayUrl: input.authority.remote.endpoint.displayUrl,
      fingerprint: input.authority.remote.endpoint.fingerprint,
    },
  },
  sourceRef,
  destinationRef,
  transportMode: input.authority.transportMode,
  configureUpstream: true,
});

export const runQuickPushPublish = async (
  input: QuickPushPublishInput,
  deps: QuickPushPublishDeps,
): Promise<QuickPushPublishOutcome> => {
  const localBranch = input.localBranch.trim();
  const destinationBranch = input.target.branch.trim();
  if (!localBranch || localBranch === 'HEAD' || !destinationBranch) {
    throw new QuickPushPublishError('INVALID_REQUEST', 'A local branch and a destination branch are required');
  }
  if (!input.expectedHead.trim()) {
    throw new QuickPushPublishError('INVALID_REQUEST', 'An expected HEAD is required before publishing');
  }

  const sourceRef = `refs/heads/${localBranch}`;
  const destinationRef = `refs/heads/${destinationBranch}`;
  const request = buildQuickPushPublishRequest(input, sourceRef, destinationRef);

  let plan: QuickPushPublishPlan;
  try {
    plan = await deps.plan(request);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new QuickPushPublishError('PLAN_FAILED', `Quick push publish planning failed: ${detail}`, { cause: error });
  }

  if (!plan.internalPlan.sourceSha || plan.internalPlan.sourceSha !== input.expectedHead) {
    throw new QuickPushPublishError(
      'STALE_HEAD',
      'The planned publish SHA does not match the preflight HEAD; refresh Git status and try again',
    );
  }
  if (plan.internalPlan.target.sourceRef !== sourceRef
    || plan.internalPlan.target.destinationRef !== destinationRef
    || plan.internalPlan.target.configureUpstream !== true) {
    throw new QuickPushPublishError(
      'INVALID_PLAN',
      'The planned publish does not use the requested refs and upstream configuration',
    );
  }

  let terminal: QuickPushPublishTerminal;
  try {
    terminal = await deps.execute(plan.operationId);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new QuickPushPublishError('EXECUTE_FAILED', `Quick push publish execution failed: ${detail}`, { cause: error });
  }

  const state = isPublishState(terminal.state) ? terminal.state : 'failed';
  const outcome: QuickPushPublishOutcome = { state, operationId: plan.operationId };
  if (terminal.error) {
    outcome.error = {
      code: terminal.error.code ?? '',
      message: terminal.error.message ?? '',
    };
  }
  return outcome;
};
