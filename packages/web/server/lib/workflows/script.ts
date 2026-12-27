import { globalNames, parseProgram, Runtime } from 'psychoscript';
import { z } from 'zod';

import { isBoolean, isPlainObject, isRecord, isString } from '../shared/guards.js';
import type { JsonValue } from '../shared/json-values.js';
import { WorkflowArgsError, readArgsMeta } from './args.js';
import type { WorkflowArgsSpec } from './args.js';
import { workflowProgram } from './sandbox.js';
import { locatedError, scriptDiagnostic } from './diagnostics.js';
import { WorkflowTriggerError, readTriggerMeta } from './triggers/meta.js';
import type { WorkflowTriggerMeta } from './triggers/meta.js';

const WORKFLOW_SCRIPT_MAX_LENGTH = 100_000;
export const MAX_DESCRIPTION_LENGTH = 700;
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
  typescript: boolean;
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
      while (position < source.length && !/[\r\n\u2028\u2029]/.test(source[position] ?? '')) position += 1;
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

type Statement = Extract<ReturnType<typeof parseProgram>, { ok: true }>['program']['body'][number];
type Expression = NonNullable<Extract<Statement, { type: 'ReturnStatement' }>['argument']>;
type ArrayElement = Extract<Expression, { type: 'ArrayExpression' }>['elements'][number];
const staticMetaError = () => new WorkflowScriptError('meta must be a plain object literal with static values and fixed keys');

const numberSchema = z.number();
const isNumber = (value: unknown): value is number => numberSchema.safeParse(value).success;

const literalNumber = (value: number) => Number.isFinite(value) ? value || 0 : null;

const literalValue = (node: Expression): JsonValue | undefined => {
  switch (node.type) {
    case 'Literal':
      if (isNumber(node.value)) return literalNumber(node.value);
      if (node.value === null || isBoolean(node.value) || isString(node.value)) return node.value;
      break;
    case 'Identifier':
      if (node.name === 'undefined') return undefined;
      break;
    case 'UnaryExpression':
      if ((node.operator === '-' || node.operator === '+') && node.argument.type === 'Literal' && isNumber(node.argument.value)) {
        return literalNumber(node.operator === '-' ? -node.argument.value : node.argument.value);
      }
      break;
    case 'TemplateLiteral': {
      const cooked = node.quasis[0]?.value.cooked;
      if (!node.expressions.length && isString(cooked)) return cooked;
      break;
    }
    case 'ArrayExpression':
      return node.elements.map((item: ArrayElement) => {
        if (!item) return null;
        if (item.type === 'SpreadElement') throw staticMetaError();
        return literalValue(item) ?? null;
      });
    case 'ObjectExpression': {
      const entries = new Map<string, JsonValue>();
      for (const property of node.properties) {
        if (property.type !== 'Property' || property.kind !== 'init' || property.method || property.shorthand || property.computed) throw staticMetaError();
        const key = property.key.type === 'Identifier' ? property.key.name : literalValue(property.key);
        if (!isString(key) && !isNumber(key)) throw staticMetaError();
        const value = literalValue(property.value);
        if (key === '__proto__') continue;
        if (value === undefined) entries.delete(String(key));
        else entries.set(String(key), value);
      }
      return Object.fromEntries(entries);
    }
  }
  throw staticMetaError();
};

const readMeta = (value: JsonValue | undefined) => {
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

const compiler = Runtime.make();
const availableGlobals = () => {
  const prelude = compiler.compile(workflowProgram(''));
  if (!prelude.ok) throw new WorkflowScriptError(prelude.error.message);
  return new Set([...globalNames, ...prelude.value.globals, 'args']);
};

export const parseWorkflowScript = (source: string, checkGlobals = true): WorkflowScript => {
  if (!isWorkflowString(source) || !source.trim()) {
    throw new WorkflowScriptError('script is required: export const meta = { name, description, phases } followed by the body');
  }
  if (source.length > WORKFLOW_SCRIPT_MAX_LENGTH) {
    throw new WorkflowScriptError(`script is ${source.length} characters; the limit is ${WORKFLOW_SCRIPT_MAX_LENGTH}`);
  }
  const start = skipBlank(source, 0);
  const declaration = META_DECLARATION.exec(source.slice(start));
  if (!declaration) throw new WorkflowScriptError('The script must start with export const meta = { name, description, phases }');
  const literalStart = skipBlank(source, start + declaration[0].length);
  if (source[literalStart] !== '{') throw new WorkflowScriptError('meta must be a plain object literal');
  const prefix = 'return ';
  const code = prefix + source.slice(literalStart);
  const js = parseProgram(code);
  const typescript = !js.ok;
  const parsed = js.ok ? js : parseProgram(code, { typescript });
  if (!parsed.ok) {
    throw new WorkflowScriptError(`The script does not compile: ${locatedError(parsed.error.message, source, literalStart, prefix)}`);
  }
  if (parsed.program.body.some((statement: Statement) => statement.type === 'ImportDeclaration')) {
    throw new WorkflowScriptError('A workflow cannot import modules; use agent(), ask(), step(), parallel(), pipeline(), phase(), log() and args');
  }
  const first = parsed.program.body[0];
  if (first?.type !== 'ReturnStatement' || first.argument?.type !== 'ObjectExpression') throw staticMetaError();
  const meta = readMeta(literalValue(first.argument));
  const literalEnd = literalStart + first.argument.end - prefix.length;
  let bodyStart = skipBlank(source, literalEnd);
  if (source[bodyStart] === ';') bodyStart += 1;
  const body = source.slice(bodyStart);
  const compiled = compiler.compile(workflowProgram(body), { typescript });
  if (!compiled.ok) {
    throw new WorkflowScriptError(`The script does not compile: ${locatedError(compiled.error.message, source, bodyStart, '\n')}`);
  }
  if (checkGlobals) {
    const available = availableGlobals();
    const missing = compiled.value.globals.filter((name) => !available.has(name) || name === 'require');
    if (missing.length) {
      const name = missing[0];
      const message = `Unknown workflow global: ${missing.slice(0, 8).join(', ')}. Use the workflow helpers or declare it locally.`;
      const positions = identifierPositions(parsed.program.body.slice(1), name).map(({ start, end }) => ({
        start: literalStart + start - prefix.length,
        end: literalStart + end - prefix.length,
      }));
      if (positions.length === 1 && positions[0]) throw new WorkflowScriptError(scriptDiagnostic(message, source, positions[0].start));
      for (const { start, end } of positions.slice(0, 4)) {
        const probe = compiler.compile(workflowProgram(source.slice(bodyStart, start) + 'undefined' + source.slice(end)), { typescript });
        if (probe.ok && name && !probe.value.globals.includes(name)) throw new WorkflowScriptError(scriptDiagnostic(message, source, start));
      }
      const matches = positions.slice(0, 4).map(({ start }) => scriptDiagnostic(`${name}`, source, start));
      throw new WorkflowScriptError([message, ...matches].join('\n'));
    }
  }
  for (const title of findPhaseCalls(body)) {
    if (meta.phases.length > 0 && !meta.phases.includes(title)) {
      throw new WorkflowScriptError(`phase("${title}") is not listed in meta.phases; list every phase title exactly as phase() spells it`);
    }
  }
  return { meta, body, typescript };
};

const identifierPositions = (nodes: unknown[], name: string | undefined) => {
  const positions: { start: number; end: number }[] = [];
  const pending = nodes.reverse();
  while (pending.length) {
    const node = pending.pop();
    if (Array.isArray(node)) {
      for (let i = node.length - 1; i >= 0; i--) pending.push(node[i]);
    } else if (isRecord(node) && 'type' in node) {
      if (node.type === 'Identifier' && node.name === name && isNumber(node.start) && isNumber(node.end)) {
        positions.push({ start: node.start, end: node.end });
      }
      for (const [key, child] of Object.entries(node).reverse()) {
        if ((key === 'property' || key === 'key') && 'computed' in node && !node.computed) continue;
        if (Array.isArray(child) || isRecord(child)) pending.push(child);
      }
    }
  }
  return positions;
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
