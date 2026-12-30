import { createHash } from 'node:crypto';
import type { spawn as nodeSpawn, ChildProcess } from 'node:child_process';
import type { EnvironmentRuntime } from '../environment/runtime.js';
import { killCommandTree, shellLaunch, startTrackedCommand } from '../fs/exec-command.js';
import { createExecOutput } from '../fs/exec-output.js';
import type { JsonObject, JsonValue } from '../magic-prompts/runtime.js';
import { HOOKS_RUN_BUDGET_MS, hookFingerprint, hookMatchTarget, hookMatches } from './events.js';
import type { HookDefinition, HookEventName } from './events.js';
import type { EffectiveHook, HookScope } from './runtime.js';
import { classifyHookRead, type HookReadScope } from './read-scope.js';
import { readHookResultNotice } from './result-notice.js';
import { STOP_BLOCK_WARNING } from './plugin-contract.js';

const DEFAULT_MAX_OUTPUT_BYTES = 64 * 1024;
const MAX_REASON_LENGTH = 2_000;
const MAX_ADDITIONAL_CONTEXT_BYTES = 64 * 1024;
export { STOP_BLOCK_WARNING };

export type HookRunOutcomeStatus = 'ok' | 'blocked' | 'error';

export interface HookRunOutcome {
  hookId: string;
  hookName: string;
  scope: HookScope;
  status: HookRunOutcomeStatus;
  exitCode?: number;
  timedOut?: boolean;
  warning?: true;
  reason?: string;
  notice?: ReturnType<typeof readHookResultNotice>;
}

export type HookPermissionResult = { effect?: 'allow' | 'ask' | 'deny'; message?: string };

export interface HookRunResult {
  ran: number;
  skipped?: number;
  outcomes: HookRunOutcome[];
  hasUpdatedInput: boolean;
  updatedInput?: JsonValue | undefined;
  blocked?: { reason: string; requiresApproval?: true; policy?: string; readScope?: HookReadScope };
  additionalContext?: string;
  permission?: HookPermissionResult;
  budgetExceeded?: boolean;
}

export interface HookRunInput {
  event: HookEventName;
  directory: string | null;
  workingDirectory: string;
  sessionID?: string;
  data: JsonObject;
  inputIncomplete?: boolean;
}

export interface HookRunnerDependencies {
  spawn: typeof nodeSpawn;
  agentShellVariableNames?: EnvironmentRuntime['agentShellVariableNames'];
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  shell?: string;
  shellFlag?: string;
  maxOutputBytes?: number;
  budgetMs?: number;
  killTree?: (child: ChildProcess) => Promise<void>;
}

type RawExecution =
  | { outcome: 'exited'; exitCode: number | undefined; stdout: string; stderr: string; outputTruncated: boolean }
  | { outcome: 'timedOut'; stdout: string; stderr: string; outputTruncated: boolean }
  | { outcome: 'spawnError'; stdout: string; stderr: string; outputTruncated: boolean; error: string };

const isJsonObject = (value: JsonValue | undefined): value is JsonObject => (
  value !== null && typeof value === 'object' && !Array.isArray(value)
);

const isJsonString = (value: JsonValue | undefined): value is string => typeof value === 'string';

const hasOwn = (input: JsonObject, key: string) => Object.prototype.hasOwnProperty.call(input, key);

const stringField = (value: JsonValue | undefined) => (
  isJsonString(value) && value.trim().length > 0 ? value.trim() : undefined
);

const clipReason = (value: string) => (
  value.length > MAX_REASON_LENGTH ? `${value.slice(0, MAX_REASON_LENGTH)}…` : value
);

const clipUtf8ToBytes = (value: string, maxBytes: number) => {
  if (maxBytes <= 0) return '';
  if (Buffer.byteLength(value, 'utf8') <= maxBytes) return value;
  let low = 0;
  let high = value.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (Buffer.byteLength(value.slice(0, mid), 'utf8') <= maxBytes) low = mid;
    else high = mid - 1;
  }
  if (low > 0) {
    const code = value.charCodeAt(low - 1);
    if (code >= 0xd800 && code <= 0xdbff) low -= 1;
  }
  return value.slice(0, low);
};

const defaultBlockReason = (hook: HookDefinition) => `Blocked by hook "${hook.name}"`;

const parseJsonObject = (stdout: string): JsonObject | undefined => {
  const text = stdout.trim();
  if (!text) return undefined;
  try {
    const parsed: JsonValue = JSON.parse(text);
    return isJsonObject(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
};

export const createHookRunner = (dependencies: HookRunnerDependencies) => {
  const {
    spawn,
    platform = process.platform,
    maxOutputBytes = DEFAULT_MAX_OUTPUT_BYTES,
    budgetMs = HOOKS_RUN_BUDGET_MS,
  } = dependencies;

  const runHookCommand = (hook: HookDefinition, payload: JsonObject, cwd: string, timeoutMs: number): Promise<RawExecution> => new Promise((resolve) => {
    const baseEnv = dependencies.env ?? process.env;
    const launch = dependencies.shell && dependencies.shellFlag
      ? { shell: dependencies.shell, shellFlag: dependencies.shellFlag, command: hook.command, windowsVerbatimArguments: false }
      : shellLaunch(hook.command, platform, baseEnv.SHELL, baseEnv.ComSpec);
    const killTree = dependencies.killTree ?? ((child: ChildProcess) => killCommandTree(child, spawn, { platform }));

    let tracked: ReturnType<typeof startTrackedCommand>;
    try {
      tracked = startTrackedCommand(spawn, () => spawn(launch.shell, [launch.shellFlag, launch.command], {
        cwd,
        env: {
          ...baseEnv,
          OPENCHAMBER_HOOK_EVENT: hook.event,
          OPENCHAMBER_HOOK_ID: hook.id,
          OPENCHAMBER_HOOK_NAME: hook.name,
        },
        windowsHide: true,
        detached: platform !== 'win32',
        windowsVerbatimArguments: launch.windowsVerbatimArguments,
        stdio: ['pipe', 'pipe', 'pipe'],
      }));
    } catch (error) {
      resolve({
        outcome: 'spawnError',
        stdout: '',
        stderr: '',
        outputTruncated: false,
        error: error instanceof Error ? error.message : String(error),
      });
      return;
    }

    const { child, release } = tracked;
    const output = createExecOutput(maxOutputBytes);
    let settled = false;

    const settle = (result: RawExecution) => {
      if (settled) return;
      settled = true;
      release();
      clearTimeout(timer);
      resolve(result);
    };

    const timer = setTimeout(() => {
      void killTree(child);
      child.stdin?.destroy();
      child.stdout?.destroy();
      child.stderr?.destroy();
      settle({ outcome: 'timedOut', stdout: '', stderr: '', outputTruncated: false });
    }, timeoutMs);

    child.stdout?.on('data', output.stdout);
    child.stderr?.on('data', output.stderr);
    child.stdin?.on('error', () => {});
    try {
      child.stdin?.end(`${JSON.stringify(payload)}\n`);
    } catch {
      void 0;
    }

    child.on('error', (error) => {
      settle({
        outcome: 'spawnError',
        stdout: '',
        stderr: '',
        outputTruncated: false,
        error: error instanceof Error ? error.message : String(error),
      });
    });

    child.on('close', (code) => {
      const captured = output.finish();
      settle({
        outcome: 'exited',
        exitCode: code === null ? undefined : code,
        stdout: captured.stdout,
        stderr: captured.stderr,
        outputTruncated: captured.outputTruncated === true,
      });
    });
  });

  const run = async (hooks: readonly EffectiveHook[], input: HookRunInput): Promise<HookRunResult> => {
    const target = hookMatchTarget(input.event, input.data);
    if (input.event === 'UserPromptSubmit' && !target.trim() && hooks.some(({ hook }) => hook.event === input.event && hook.matcher)) {
      return { ran: 0, outcomes: [], hasUpdatedInput: false, blocked: { reason: 'Cannot verify the agent for a prompt guard.' } };
    }
    const matching = hooks.filter(({ hook }) => hook.event === input.event && hookMatches(hook, target));
    const outcomes: HookRunOutcome[] = [];
    let skipped = 0;

    if (input.inputIncomplete === true && matching.length > 0) {
      const reason = clipReason('Hook input was incomplete or could not be serialized; matching hooks were not run');
      if (input.event === 'UserPromptSubmit' || input.event === 'PreToolUse') {
        return { ran: 0, outcomes, hasUpdatedInput: false, blocked: { reason } };
      }
      if (input.event === 'PermissionRequest') {
        return {
          ran: 0,
          outcomes,
          hasUpdatedInput: false,
          permission: { effect: 'deny', message: reason },
        };
      }
    }

    let blocked: { reason: string } | undefined;
    const consentRequests: Array<[HookScope, string, string]> = [];
    let inputLocked = false;
    let hasUpdatedInput = false;
    let updatedInput: JsonValue | undefined;
    const additionalContexts: string[] = [];
    let additionalContextBytes = 0;
    const addAdditionalContext = (context: string) => {
      const separator = additionalContexts.length > 0 ? 2 : 0;
      const remaining = MAX_ADDITIONAL_CONTEXT_BYTES - additionalContextBytes - separator;
      if (remaining <= 0) return;
      const clipped = clipUtf8ToBytes(context, remaining);
      if (!clipped) return;
      additionalContexts.push(clipped);
      additionalContextBytes += separator + Buffer.byteLength(clipped, 'utf8');
    };
    let budgetExceeded = false;
    const deadline = Date.now() + Math.max(0, budgetMs);

    const initialEffect = input.data.effect === 'allow' || input.data.effect === 'ask' ? input.data.effect : undefined;
    let effect: 'allow' | 'ask' | 'deny' | undefined = input.event === 'PermissionRequest' ? initialEffect : undefined;
    let permissionTouched = false;
    let permissionMessage: string | undefined;

    const failClosed = (reason: string) => {
      if (input.event === 'UserPromptSubmit' || input.event === 'PreToolUse') {
        if (!blocked) blocked = { reason: clipReason(reason) };
        return true;
      }
      if (input.event === 'PermissionRequest') {
        if (effect !== 'deny') {
          effect = 'deny';
          permissionTouched = true;
          permissionMessage = clipReason(reason);
        }
        return true;
      }
      return false;
    };

    for (const { scope, hook } of matching) {
      const remainingMs = deadline - Date.now();
      if (remainingMs <= 0) {
        budgetExceeded = true;
        break;
      }
      const timeoutMs = Math.min(hook.timeoutMs, remainingMs);
      const timeoutClamped = timeoutMs < hook.timeoutMs;
      const eventData = { ...input.data };
      if (input.event === 'PreToolUse' && hasUpdatedInput) Object.assign(eventData, { tool_input: updatedInput });
      if (input.event === 'PermissionRequest' && effect) Object.assign(eventData, { effect });

      const payload = {
        ...eventData,
        hook_event_name: input.event,
        hook_id: hook.id,
        hook_name: hook.name,
        hook_scope: scope,
        cwd: input.workingDirectory,
        directory: input.directory ?? input.workingDirectory,
      };
      if (input.sessionID) Object.assign(payload, { session_id: input.sessionID });
      if (input.inputIncomplete === true) Object.assign(payload, { input_incomplete: true });

      const execution = await runHookCommand(hook, payload, input.workingDirectory, timeoutMs);
      const outcomeBase = { hookId: hook.id, hookName: hook.name, scope };

      if (execution.outcome === 'timedOut') {
        const reason = `Hook timed out after ${timeoutMs}ms`;
        outcomes.push({
          ...outcomeBase,
          status: 'error',
          timedOut: true,
          reason,
        });
        if (timeoutClamped) {
          budgetExceeded = true;
          break;
        }
        if (failClosed(reason)) break;
        continue;
      }
      if (execution.outcome === 'spawnError') {
        const reason = 'Hook command could not be started';
        outcomes.push({ ...outcomeBase, status: 'error', reason });
        if (failClosed(reason)) break;
        continue;
      }
      if (execution.outputTruncated) {
        const reason = `Hook output exceeded ${maxOutputBytes} bytes`;
        const outcome: HookRunOutcome = {
          ...outcomeBase,
          status: 'error',
          reason,
        };
        if (execution.exitCode !== undefined) outcome.exitCode = execution.exitCode;
        outcomes.push(outcome);
        if (failClosed(reason)) break;
        continue;
      }
      if (execution.exitCode === 2) {
        if (input.event === 'Stop') {
          outcomes.push({ ...outcomeBase, status: 'error', warning: true, exitCode: 2, reason: STOP_BLOCK_WARNING });
          continue;
        }
        const parsed = parseJsonObject(execution.stdout);
        const hookSpecific = parsed && isJsonObject(parsed.hookSpecificOutput) ? parsed.hookSpecificOutput : undefined;
        const reason = clipReason(
          stringField(execution.stderr)
          ?? stringField(parsed?.reason)
          ?? stringField(hookSpecific?.permissionDecisionReason)
          ?? stringField(hookSpecific?.reason)
          ?? defaultBlockReason(hook),
        );
        outcomes.push({ ...outcomeBase, status: 'blocked', exitCode: 2, reason });
        if (input.event === 'UserPromptSubmit' || input.event === 'PreToolUse') {
          blocked = { reason };
          break;
        }
        if (input.event === 'PermissionRequest') {
          effect = 'deny';
          permissionTouched = true;
          permissionMessage = reason;
          break;
        }
        continue;
      }
      if (execution.exitCode !== 0) {
        const reason = execution.exitCode === undefined
          ? 'Hook command ended without an exit code'
          : `Hook command exited with code ${execution.exitCode}`;
        const outcome: HookRunOutcome = {
          ...outcomeBase,
          status: 'error',
          reason,
        };
        if (execution.exitCode !== undefined) outcome.exitCode = execution.exitCode;
        outcomes.push(outcome);
        if (failClosed(reason)) break;
        continue;
      }

      const parsed = parseJsonObject(execution.stdout);
      if (!parsed && execution.stdout.trim().length > 0) {
        const reason = 'Hook returned invalid JSON output';
        outcomes.push({ ...outcomeBase, status: 'error', exitCode: 0, reason });
        if (failClosed(reason)) break;
        continue;
      }
      const hookSpecific = isJsonObject(parsed?.hookSpecificOutput) ? parsed.hookSpecificOutput : undefined;
      const warning = hookSpecific && hasOwn(hookSpecific, 'warning') ? stringField(hookSpecific.warning) : undefined;
      if (input.event === 'Stop') {
        const veto = [parsed?.decision, hookSpecific?.decision, hookSpecific?.permissionDecision]
          .map(stringField).some((decision) => decision === 'block' || decision === 'deny');
        if (veto || parsed?.continue === false) {
          outcomes.push({ ...outcomeBase, status: 'error', warning: true, exitCode: 0, reason: STOP_BLOCK_WARNING });
          continue;
        }
        if (!warning && hookSpecific?.skipped === true) {
          skipped += 1;
          continue;
        }
      }
      const outcome: HookRunOutcome = warning
        ? { ...outcomeBase, status: 'error', exitCode: 0, warning: true, reason: clipReason(warning) }
        : { ...outcomeBase, status: 'ok', exitCode: 0 };
      const notice = !warning && readHookResultNotice(input.event, hookSpecific?.notice);
      if (notice) outcome.notice = notice;
      outcomes.push(outcome);
      if (!parsed) continue;

      const recordBlock = (reason: string) => {
        outcome.status = 'blocked';
        outcome.reason = reason;
        delete outcome.warning;
        delete outcome.notice;
      };

      if (input.event === 'UserPromptSubmit') {
        const decision = stringField(parsed.decision) ?? stringField(hookSpecific?.decision);
        if (decision === 'block' || decision === 'deny') {
          blocked = {
            reason: clipReason(
              stringField(parsed.reason)
              ?? stringField(hookSpecific?.reason)
              ?? defaultBlockReason(hook),
            ),
          };
          recordBlock(blocked.reason);
          break;
        }
        const context = stringField(hookSpecific?.additionalContext) ?? stringField(parsed.additionalContext);
        if (context) addAdditionalContext(context);
        continue;
      }

      if (input.event === 'PreToolUse') {
        const decision = stringField(parsed.decision) ?? stringField(hookSpecific?.decision);
        const permissionDecision = stringField(hookSpecific?.permissionDecision);
        if (decision === 'block' || decision === 'deny' || permissionDecision === 'deny') {
          blocked = {
            reason: clipReason(
              stringField(parsed.reason)
              ?? stringField(hookSpecific?.permissionDecisionReason)
              ?? defaultBlockReason(hook),
            ),
          };
          recordBlock(blocked.reason);
          break;
        }
        if (decision === 'ask' || permissionDecision === 'ask') {
          const consentReason = stringField(parsed.reason)
            ?? stringField(hookSpecific?.permissionDecisionReason) ?? defaultBlockReason(hook);
          consentRequests.push([scope, hook.id, consentReason]);
          if (!input.sessionID || !stringField(input.data.tool_use_id)) {
            blocked = { reason: clipReason(consentReason) };
            recordBlock(blocked.reason);
            break;
          }
        }
        if (hookSpecific?.lockInput === true) inputLocked = true;
        if (inputLocked && ((hookSpecific && hasOwn(hookSpecific, 'updatedInput')) || hasOwn(parsed, 'updatedInput'))) {
          blocked = { reason: 'A hook tried to replace protected tool input.' };
          recordBlock(blocked.reason);
          break;
        }
        if (hookSpecific && hasOwn(hookSpecific, 'updatedInput')) {
          hasUpdatedInput = true;
          updatedInput = hookSpecific.updatedInput;
        } else if (hasOwn(parsed, 'updatedInput')) {
          hasUpdatedInput = true;
          updatedInput = parsed.updatedInput;
        }
        const context = stringField(hookSpecific?.additionalContext) ?? stringField(parsed.additionalContext);
        if (context) addAdditionalContext(context);
        continue;
      }

      if (input.event === 'SessionStart' || input.event === 'SubagentStart') {
        const context = stringField(hookSpecific?.additionalContext) ?? stringField(parsed.additionalContext);
        if (context) addAdditionalContext(context);
        continue;
      }

      if (input.event === 'PermissionRequest') {
        const rawDecision = stringField(parsed.decision)
          ?? stringField(hookSpecific?.decision)
          ?? stringField(hookSpecific?.permissionDecision);
        const nextEffect = rawDecision === 'block'
          ? 'deny'
          : rawDecision === 'allow' || rawDecision === 'ask' || rawDecision === 'deny'
            ? rawDecision
            : undefined;
        const message = stringField(parsed.message)
          ?? stringField(parsed.reason)
          ?? stringField(hookSpecific?.reason);
        if (nextEffect) {
          effect = nextEffect;
          permissionTouched = true;
          if (message) permissionMessage = clipReason(message);
          if (nextEffect === 'deny') {
            recordBlock(permissionMessage ?? defaultBlockReason(hook));
            break;
          }
        } else if (message) {
          permissionTouched = true;
          permissionMessage = clipReason(message);
        }
      }
    }

    if (budgetExceeded) {
      const reason = 'Hook execution exceeded the total time budget';
      if (input.event === 'UserPromptSubmit' || input.event === 'PreToolUse') {
        if (!blocked) blocked = { reason };
      } else if (input.event === 'PermissionRequest') {
        if (effect !== 'deny') {
          effect = 'deny';
          permissionTouched = true;
          permissionMessage = reason;
        }
      }
    }

    const result: HookRunResult = {
      ran: outcomes.length,
      outcomes,
      hasUpdatedInput,
    };
    if (skipped) result.skipped = skipped;
    if (blocked) result.blocked = blocked;
    else if (consentRequests[0]) {
      const policy = createHash('sha256').update(JSON.stringify([
        input.workingDirectory, matching.map(({ scope, hook }) => [scope, hookFingerprint(hook)]), consentRequests,
      ])).digest('hex');
      result.blocked = { reason: clipReason(consentRequests[0][2]), requiresApproval: true, policy };
      if (consentRequests.length === 1 && !hasUpdatedInput) {
        const readScope = await classifyHookRead(input.data, input.directory, dependencies.agentShellVariableNames,
          dependencies.env, input.workingDirectory);
        if (readScope) result.blocked.readScope = readScope;
      }
    }
    if (hasUpdatedInput) result.updatedInput = updatedInput;
    if (additionalContexts.length > 0) result.additionalContext = additionalContexts.join('\n\n');
    if (input.event === 'PermissionRequest' && permissionTouched && (effect || permissionMessage)) {
      const permission: HookPermissionResult = {};
      if (effect) permission.effect = effect;
      if (permissionMessage) permission.message = permissionMessage;
      result.permission = permission;
    }
    if (budgetExceeded) result.budgetExceeded = true;
    return result;
  };

  return { run };
};

export type HookRunner = ReturnType<typeof createHookRunner>;
