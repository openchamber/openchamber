import type { Handoff } from '../dispatch-results/provider-recovery.js';
import type { createDispatchResultsRuntime } from '../dispatch-results/runtime.js';
import type { createOpenChamberSessionService } from '../openchamber-sessions/routes.js';
import { asNonEmptyString, isBoolean } from '../shared/guards.js';
import type { ControlInput, SessionActionResult } from './contracts.js';

interface SessionPayload {
  directory?: string;
  projectId?: string;
  title?: string;
  prompt?: string;
  model?: string;
  agent?: string;
  variant?: string;
  goal?: boolean;
  goalTokenBudget?: unknown;
  worktree?: { name?: string; branchName?: string; startRef?: string; existingBranch?: string };
  setUpstream?: boolean;
  messageId?: string;
  pullRequest?: unknown;
  promptedBySessionId?: string;
}

const hasText = (value: unknown): value is string => Boolean(asNonEmptyString(value));

export function sessionPayload(input: ControlInput, directory: string | null, promptedBy: string | null) {
  const payload: SessionPayload = {};
  if (directory) payload.directory = directory;
  if (hasText(input.projectId)) payload.projectId = input.projectId.trim();
  if (hasText(input.title)) payload.title = input.title.trim();
  if (hasText(input.prompt)) payload.prompt = input.prompt.trim();
  if (hasText(input.model)) payload.model = input.model.trim();
  if (hasText(input.agent)) payload.agent = input.agent.trim();
  if (hasText(input.variant)) payload.variant = input.variant.trim();
  if (input.goal === true) payload.goal = true;
  if (input.goalTokenBudget !== undefined) payload.goalTokenBudget = input.goalTokenBudget;
  if (hasText(input.worktree) || input.pullRequest !== undefined || hasText(input.existingBranch)) {
    const worktree: NonNullable<SessionPayload['worktree']> = {};
    if (hasText(input.worktree)) worktree.name = input.worktree.trim();
    if (hasText(input.branch)) worktree.branchName = input.branch.trim();
    if (hasText(input.startRef)) worktree.startRef = input.startRef.trim();
    if (hasText(input.existingBranch)) worktree.existingBranch = input.existingBranch.trim();
    payload.worktree = worktree;
  }
  if (isBoolean(input.setUpstream)) payload.setUpstream = input.setUpstream;
  if (hasText(input.messageId)) payload.messageId = input.messageId.trim();
  if (input.pullRequest !== undefined) payload.pullRequest = input.pullRequest;
  if (promptedBy) payload.promptedBySessionId = promptedBy;
  return payload;
}

export function recoveryHandoff(payload: SessionPayload, result: SessionActionResult, authority: ControlInput['authority']): Handoff | undefined {
  if (!payload.prompt || !result.directory) return;
  return {
    text: payload.prompt,
    directory: result.directory,
    title: result.title,
    agent: result.agent,
    model: result.model ? `${result.model.providerID}/${result.model.modelID}` : payload.model,
    variant: result.variant,
    authority: asNonEmptyString(authority) ?? undefined,
  };
}

export function connectProviderRecovery(
  dispatchResults: ReturnType<typeof createDispatchResultsRuntime> | null,
  sessionService: ReturnType<typeof createOpenChamberSessionService>,
) {
  dispatchResults?.setProviderReplacement?.(async (owner, assignment) => {
    const { directory, title, model, variant, agent, authority } = assignment;
    const created = await sessionService.create({
      directory,
      ...(title && { title }),
      ...(model && { model }),
      ...(variant && { variant }),
      ...(agent && { agent }),
    }, { operatorParentId: owner, ...(authority && { authority }) });
    return created.sessionId;
  });
}
