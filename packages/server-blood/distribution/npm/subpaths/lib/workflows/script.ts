import { globalNames, parseProgram, Runtime } from 'psychoscript';
import { binding } from '../../native.js';
import { isRecord, isNumber, isString } from '../shared/object-guards.js';
import { workflowProgram } from './sandbox.js';
import { locatedError, scriptDiagnostic } from './diagnostics.js';
import { readArgsMeta, WorkflowArgsError } from './args.js';
import { readTriggerMeta, WorkflowTriggerError } from './triggers/meta.js';
import type { WorkflowScript } from '../../../contracts/lib/workflows/script.js';
export type { WorkflowScript } from '../../../contracts/lib/workflows/script.js';

export class WorkflowScriptError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WorkflowScriptError';
  }
}
function fail(message: string): never { throw new WorkflowScriptError(message); }
const compiler = Runtime.make();
const skip = binding<(source: string, offset: number, error: typeof fail) => number>('spaces.scriptStart');
const titles = binding<(body: string) => string[]>('spaces.scriptPhases');
type Statement = Extract<ReturnType<typeof parseProgram>, { ok: true }>['program']['body'][number];
type MetaNode = Extract<Extract<Statement, { type: 'ReturnStatement' }>['argument'], { type: 'ObjectExpression' }>;
const literal = binding<(node: MetaNode, error: typeof fail) => {
  name: string; description: string; phases: string[]; args?: Parameters<typeof readArgsMeta>[0];
  triggers?: unknown; concurrency?: unknown;
}>('spaces.scriptMeta');

function metadata(node: MetaNode) {
  const raw = literal(node, fail);
  const { name, description, phases } = raw;
  try {
    const triggers = readTriggerMeta(raw);
    return { name, description, phases, args: readArgsMeta(raw.args), ...triggers };
  } catch (error) {
    if (error instanceof WorkflowTriggerError || error instanceof WorkflowArgsError) fail(error.message);
    throw error;
  }
}

function positions(nodes: unknown[], name: string, offset: number) {
  const result: { start: number; end: number }[] = [];
  const stack = nodes.reverse();
  while (stack.length && result.length < 4) {
    const node = stack.pop();
    if (Array.isArray(node)) {
      for (let i = node.length - 1; i >= 0; i--) stack.push(node[i]);
    } else if (isRecord(node) && 'type' in node) {
      if (node.type === 'Identifier' && 'name' in node && node.name === name &&
        isNumber(node.start) && isNumber(node.end)) {
        result.push({ start: node.start + offset, end: node.end + offset });
      }
      for (const [key, value] of Object.entries(node).reverse()) {
        if ((key === 'property' || key === 'key') && 'computed' in node && !node.computed) continue;
        if (Array.isArray(value) || isRecord(value)) stack.push(value);
      }
    }
  }
  return result;
}

export function parseWorkflowScript(source: string, checkGlobals = true): WorkflowScript {
  if (!isString(source) || !source.trim()) fail('script is required: export const meta = { name, description, phases } followed by the body');
  if (source.length > 100000) fail(`script is ${source.length} characters; the limit is 100000`);
  const start = skip(source, 0, fail);
  const declaration = /^export\s+const\s+meta\s*=\s*/.exec(source.slice(start));
  if (!declaration) fail('The script must start with export const meta = { name, description, phases }');
  const at = skip(source, start + declaration[0].length, fail);
  if (source[at] !== '{') fail('meta must be a plain object literal');
  const prefix = 'return ';
  const code = prefix + source.slice(at);
  const js = parseProgram(code);
  const typescript = !js.ok;
  const parsed = js.ok ? js : parseProgram(code, { typescript });
  if (!parsed.ok) fail(`The script does not compile: ${locatedError(parsed.error.message, source, at, prefix)}`);
  const nodes = parsed.program.body;
  if (nodes.some(n => n.type === 'ImportDeclaration')) {
    fail('A workflow cannot import modules; use agent(), ask(), step(), parallel(), pipeline(), phase(), log() and args');
  }
  const first = nodes[0];
  if (first?.type !== 'ReturnStatement' || first.argument?.type !== 'ObjectExpression') {
    fail('meta must be a plain object literal with static values and fixed keys');
  }
  const meta = metadata(first.argument);
  const offset = at - prefix.length;
  let from = skip(source, offset + first.argument.end, fail);
  if (source[from] === ';') from++;
  const body = source.slice(from);
  const compiled = compiler.compile(workflowProgram(body), { typescript });
  if (!compiled.ok) fail(`The script does not compile: ${locatedError(compiled.error.message, source, from, '\n')}`);
  if (checkGlobals) {
    const helpers = compiler.compile(workflowProgram(''));
    if (!helpers.ok) fail(helpers.error.message);
    const declared = new Set([...globalNames, ...helpers.value.globals, 'args']);
    const missing = compiled.value.globals.filter(key => key === 'require' || !declared.has(key));
    const name = missing[0];
    if (name) {
      const message = `Unknown workflow global: ${missing.slice(0, 8).join(', ')}. Use the workflow helpers or declare it locally.`;
      const hits = positions(nodes.slice(1), name, offset);
      for (const hit of hits) {
        if (hits.length === 1) fail(scriptDiagnostic(message, source, hit.start));
        const probe = compiler.compile(workflowProgram(`${source.slice(from, hit.start)}undefined${source.slice(hit.end)}`), { typescript });
        if (probe.ok && !probe.value.globals.includes(name)) fail(scriptDiagnostic(message, source, hit.start));
      }
      fail([message, ...hits.map(hit => scriptDiagnostic(name, source, hit.start))].join('\n'));
    }
  }
  for (const title of titles(body)) {
    if (meta.phases.length && !meta.phases.includes(title)) {
      fail(`phase("${title}") is not listed in meta.phases; list every phase title exactly as phase() spells it`);
    }
  }
  return { meta, body, typescript };
}
export const plannedPhases = ({ meta, body }: WorkflowScript) => meta.phases.length ? meta.phases : titles(body);
