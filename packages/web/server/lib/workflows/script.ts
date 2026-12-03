import vm from 'node:vm';

import { parseProgram } from 'psychoscript';

import { isPlainObject, isString } from '../shared/guards.js';
import type { JsonValue } from '../shared/json-values.js';
import { WorkflowArgsError, readArgsMeta } from './args.js';
import type { WorkflowArgsSpec } from './args.js';
import { workflowProgram } from './sandbox.js';
import { WorkflowTriggerError, readTriggerMeta } from './triggers/meta.js';
import type { WorkflowTriggerMeta } from './triggers/meta.js';

const WORKFLOW_SCRIPT_MAX_LENGTH = 100_000;
const MAX_DESCRIPTION_LENGTH = 500;
const MAX_PHASES = 20;
const MAX_PHASE_TITLE_LENGTH = 80;
const NAME_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;
const META_DECLARATION = /^export\s+const\s+meta\s*=\s*/;

type WorkflowText = Pick<string, 'length' | 'trim' | 'startsWith' | 'indexOf' | 'slice'> & {
  readonly [index: number]: string | undefined;
};

const isWorkflowString = (value: unknown): value is WorkflowText => isString(value);
const isMetaObject = (value: unknown): value is { name?: unknown; description?: unknown; phases?: unknown; args?: JsonValue; triggers?: unknown; concurrency?: unknown } => isPlainObject(value);

export interface WorkflowScript {
  meta: { name: string; description: string; phases: string[]; args: WorkflowArgsSpec | null } & WorkflowTriggerMeta;
  body: string;
}

export class WorkflowScriptError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WorkflowScriptError';
  }
}

const skipBlank = (source: WorkflowText, index: number) => {
  let position = index;
  while (position < source.length) {
    if (/\s/.test(source[position] ?? '')) {
      position += 1;
    } else if (source.startsWith('//', position)) {
      const end = source.indexOf('\n', position);
      position = end === -1 ? source.length : end + 1;
    } else if (source.startsWith('/*', position)) {
      const end = source.indexOf('*/', position + 2);
      if (end === -1) throw new WorkflowScriptError('The script has an unclosed comment');
      position = end + 2;
    } else {
      break;
    }
  }
  return position;
};

const objectLiteralEnd = (source: WorkflowText, start: number) => {
  let depth = 0;
  let position = start;
  while (position < source.length) {
    const char = source[position];
    if (char === '"' || char === "'" || char === '`') {
      position += 1;
      while (position < source.length && source[position] !== char) {
        position += source[position] === '\\' ? 2 : 1;
      }
    } else if (source.startsWith('//', position) || source.startsWith('/*', position)) {
      position = skipBlank(source, position) - 1;
    } else if (char === '{') {
      depth += 1;
    } else if (char === '}') {
      depth -= 1;
      if (depth === 0) return position + 1;
    }
    position += 1;
  }
  throw new WorkflowScriptError('The meta object is never closed');
};

const readMeta = (literal: string) => {
  let value: unknown;
  try {
    value = JSON.parse(vm.runInNewContext(`JSON.stringify(${literal})`, {}, { timeout: 50 }) ?? 'null');
  } catch (error) {
    throw new WorkflowScriptError(`meta must be a plain object literal: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!isMetaObject(value)) throw new WorkflowScriptError('meta must be a plain object literal');
  const name = isWorkflowString(value.name) ? value.name.trim() : '';
  if (!NAME_PATTERN.test(name)) {
    throw new WorkflowScriptError('meta.name is required: lowercase letters, digits and dashes, at most 64 characters, such as audit-routes');
  }
  const description = isWorkflowString(value.description) ? value.description.trim() : '';
  if (!description) throw new WorkflowScriptError('meta.description is required: one sentence on what the workflow does');
  if (description.length > MAX_DESCRIPTION_LENGTH) {
    throw new WorkflowScriptError(`meta.description is ${description.length} characters; the limit is ${MAX_DESCRIPTION_LENGTH}`);
  }
  const phases = value.phases === undefined ? [] : value.phases;
  if (!Array.isArray(phases) || phases.length > MAX_PHASES
    || !phases.every((phase): phase is WorkflowText => isWorkflowString(phase) && Boolean(phase.trim()) && phase.trim().length <= MAX_PHASE_TITLE_LENGTH)) {
    throw new WorkflowScriptError(`meta.phases, when given, is a list of at most ${MAX_PHASES} titles of at most ${MAX_PHASE_TITLE_LENGTH} characters`);
  }
  let triggers: WorkflowTriggerMeta;
  try {
    triggers = readTriggerMeta(value);
  } catch (error) {
    if (error instanceof WorkflowTriggerError) throw new WorkflowScriptError(error.message);
    throw error;
  }
  let args: WorkflowArgsSpec | null;
  try {
    args = readArgsMeta(value.args);
  } catch (error) {
    if (error instanceof WorkflowArgsError) throw new WorkflowScriptError(error.message);
    throw error;
  }
  return { name, description, phases: phases.map((phase) => phase.trim()), args, ...triggers };
};

export const parseWorkflowScript = (source: string): WorkflowScript => {
  if (!isWorkflowString(source) || !source.trim()) {
    throw new WorkflowScriptError('script is required: export const meta = { name, description, phases } followed by the body');
  }
  if (source.length > WORKFLOW_SCRIPT_MAX_LENGTH) {
    throw new WorkflowScriptError(`script is ${source.length} characters; the limit is ${WORKFLOW_SCRIPT_MAX_LENGTH}`);
  }
  const start = skipBlank(source, 0);
  const declaration = META_DECLARATION.exec(source.slice(start));
  if (!declaration) throw new WorkflowScriptError('The script must start with export const meta = { name, description, phases }');
  const literalStart = start + declaration[0].length;
  if (source[literalStart] !== '{') throw new WorkflowScriptError('meta must be a plain object literal');
  const literalEnd = objectLiteralEnd(source, literalStart);
  const meta = readMeta(source.slice(literalStart, literalEnd));
  let bodyStart = skipBlank(source, literalEnd);
  if (source[bodyStart] === ';') bodyStart += 1;
  const body = source.slice(bodyStart);
  if (/^\s*import\s[\s\S]*?from\s/m.test(body)) {
    throw new WorkflowScriptError('A workflow cannot import modules; the body is plain JavaScript with agent(), ask(), step(), parallel(), pipeline(), phase(), log() and args');
  }
  const compiled = parseProgram(workflowProgram(body));
  if (!compiled.ok) {
    throw new WorkflowScriptError(`The script does not compile: ${compiled.error.message.replace(/^SyntaxError: /, '')}`);
  }
  for (const title of findPhaseCalls(body)) {
    if (meta.phases.length > 0 && !meta.phases.includes(title)) {
      throw new WorkflowScriptError(`phase("${title}") is not listed in meta.phases; list every phase title exactly as phase() spells it`);
    }
  }
  return { meta, body };
};

const findPhaseCalls = (body: string) => {
  const titles: string[] = [];
  for (const match of body.matchAll(/\bphase\(\s*(["'`])((?:(?!\1).)+)\1\s*\)/g)) {
    const title = match[2] ?? '';
    if (!titles.includes(title)) titles.push(title);
  }
  return titles;
};

export const plannedPhases = ({ meta, body }: WorkflowScript) => (meta.phases.length > 0 ? meta.phases : findPhaseCalls(body));
