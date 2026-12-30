import { isRecord, isString } from '../shared/guards.js';
import type { JsonValue } from '../shared/json-values.js';
import type { HookEventName } from './events.js';

type Guards = Pick<typeof import('../shared/guards.js'), 'isRecord' | 'isString'>;

export function hookFailureCode(reason: string | undefined) {
  if (reason === 'Hook command could not be started') return 'launch';
  if (reason === 'Hook returned invalid JSON output') return 'invalid';
  if (reason && /^Hook output exceeded \d+ bytes$/.test(reason)) return 'overflow';
}

function createHookResultReader(guards: Guards) {
  const allowed = new Map(Object.entries({
    SessionStart: [
      'guard:prepared', 'guard:skipped', 'graph:prepared', 'graph:skipped', 'child:prepared', 'child:skipped',
      'hindsight:prepared', 'hindsight:skipped', 'memory:prepared', 'memory:checked', 'memory:skipped',
    ],
    UserPromptSubmit: ['memory:published', 'memory:skipped', 'hindsight:published', 'hindsight:skipped', 'question:checked'],
    PreToolUse: ['guard:checked', 'guard:approval_required', 'graph:prepared', 'graph:skipped'],
    PreCompact: ['memory:checked', 'memory:skipped'],
    Interrupt: ['memory:checked', 'memory:skipped'],
    SessionEnd: ['memory:checked', 'memory:skipped'],
    Stop: ['memory:no_auto_save', 'question:question_pending', 'question:question_clear', 'hindsight:usage',
      'hindsight:checking', 'hindsight:unverified', 'hindsight:skipped'],
  } satisfies Partial<Record<HookEventName, string[]>>));
  return (event: HookEventName, value: JsonValue | undefined) => {
    if (!guards.isRecord(value) || value.version !== 1) return;
    const { component, code } = value;
    if (!guards.isString(component) || !guards.isString(code) || !allowed.get(event)?.includes(`${component}:${code}`)) return;
    const base = { version: 1, component, code };
    if (code !== 'usage') return base;

    const { recall, docs, memory, topic } = value;
    if (!guards.isString(recall) || !['start', 'late', 'failed', 'missing'].includes(recall)
      || !guards.isString(docs) || !['updated', 'current', 'not_applicable', 'missing'].includes(docs)
      || !guards.isString(memory) || !['retained', 'no_change', 'already_recorded', 'privacy', 'failed', 'missing'].includes(memory)) return;
    const usage = { ...base, recall, docs, memory };
    if (memory === 'retained' && guards.isString(topic) && topic.length <= 64
      && /^[a-z][a-z0-9]*(?:-[a-z0-9]+)+$/.test(topic)
      && !/(?:^|-)(?:sk|gh[pousr]|github-pat|token|secret(?:-?key)?|password|passwd|credential|authorization|bearer|cookie|(?:api|private|access)-?key(?:-?id)?)(?:-|$)|[a-z0-9]{25}|\d{7}/.test(topic)) {
      return { ...usage, topic };
    }
    return usage;
  };
}

export const readHookResultNotice = createHookResultReader({ isString, isRecord });
export const HOOK_RESULT_READER = `(${createHookResultReader.toString()})({ isString: ${isString.toString()}, isRecord: ${isRecord.toString()} })`;
