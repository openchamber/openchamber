import { binding } from '../../native.js';
import { asNonEmptyString, isRecord, isString } from '../shared/guards.js';
import type * as API from '../../../contracts/lib/agent-tool/pool-call-names.js';

type Rename = typeof API.withSquadNames;
const rename = binding<(...args: [...Parameters<Rename>, RegExp]) => ReturnType<Rename>>('core.squadNames');
const source = binding<{
  (hook: true): typeof API.POOL_CALL_NAMES_HOOK;
  (hook: false): string;
}>('core.toolNames');
export const withSquadNames: Rename = (call, guards) => rename(call, guards, /"poolIds"(?=\s*:)/g);
export const readAgentCall: typeof API.readAgentCall = input => {
  const given = withSquadNames(input ?? {}, { isRecord, isString });
  return { given, requested: asNonEmptyString(given.action) };
};
export const POOL_CALL_NAMES_HELPER = source(false);
export const POOL_CALL_NAMES_HOOK = source(true);
