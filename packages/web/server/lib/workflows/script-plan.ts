import { parseProgram } from 'psychoscript';

import { asNonEmptyString, isBoolean, isPlainObject, isRecord, isString } from '../shared/guards.js';
import { isNumber } from '../shared/object-guards.js';
import type { JsonValue } from '../shared/json-values.js';
import type { WorkflowScript } from './script.js';

export interface PlannedPhase {
  phase: string | null;
  models: string[];
  sessionModel: boolean;
  scriptModel: boolean;
  agents: number | null;
}

type Field = string | number | boolean | null | undefined | Node | Field[];
interface Node { type: string; [field: string]: Field }
type ModelSource = { kind: 'model'; model: string } | { kind: 'session' } | { kind: 'script' };

const UNKNOWN: unique symbol = Symbol('unknown');
type Fields = { [key: string]: Value };
type Value = string | number | boolean | null | undefined | typeof UNKNOWN | Value[] | Fields;
const MAX_LIST = 10_000;
const MAX_TEXT = 10_000;
const FUNCTIONS = new Set(['ArrowFunctionExpression', 'FunctionExpression', 'FunctionDeclaration']);
const REPEATS_OR_SKIPS = new Set([
  'ForStatement', 'ForOfStatement', 'ForInStatement', 'WhileStatement', 'DoWhileStatement',
  'IfStatement', 'ConditionalExpression', 'LogicalExpression', 'SwitchStatement', 'CatchClause',
]);

const isNode = (value: Field): value is Node => isRecord(value);
const isFields = (value: Value): value is Fields => isPlainObject(value);
const nodesIn = (value: Field): Node[] => (Array.isArray(value) ? value.filter(isNode) : []);
const childrenOf = (node: Node) => Object.entries(node).flatMap(([field, value]) => {
  if ((field === 'key' || field === 'property') && node.computed !== true) return [];
  return isNode(value) ? [value] : nodesIn(value);
});
const isNamed = (node: Field, name: string) => isNode(node) && node.type === 'Identifier' && node.name === name;
const isCallOf = (node: Node, name: string) => node.type === 'CallExpression' && isNamed(node.callee, name);

const everyNode = (root: Node) => {
  const found: Node[] = [];
  const pending = [root];
  for (let node = pending.pop(); node; node = pending.pop()) {
    found.push(node);
    pending.push(...childrenOf(node));
  }
  return found;
};

const boundNames = (pattern: Field): string[] => {
  if (!isNode(pattern)) return [];
  switch (pattern.type) {
    case 'Identifier': return isString(pattern.name) ? [pattern.name] : [];
    case 'ObjectPattern': return nodesIn(pattern.properties).flatMap((property) => boundNames(property.type === 'Property' ? property.value : property));
    case 'ArrayPattern': return nodesIn(pattern.elements).flatMap(boundNames);
    case 'AssignmentPattern': return boundNames(pattern.left);
    case 'RestElement': return boundNames(pattern.argument);
    default: return [];
  }
};

const rootName = (node: Field): string | null => {
  let target = node;
  while (isNode(target) && target.type === 'MemberExpression') target = target.object;
  return isNode(target) && target.type === 'Identifier' && isString(target.name) ? target.name : null;
};

const createReader = (nodes: Node[], args: JsonValue) => {
  const declared = new Map<string, number>();
  const changed = new Set<string>();
  const constants = new Map<string, () => Value>();
  const declare = (pattern: Field) => {
    for (const name of boundNames(pattern)) declared.set(name, (declared.get(name) ?? 0) + 1);
  };

  const memberOf = (value: Value, key: Value): Value => {
    if (value === UNKNOWN || key === UNKNOWN) return UNKNOWN;
    if (Array.isArray(value)) {
      if (key === 'length') return value.length;
      return Number.isInteger(Number(key)) ? value[Number(key)] : UNKNOWN;
    }
    if (!isFields(value)) return UNKNOWN;
    return Object.hasOwn(value, String(key)) ? value[String(key)] : undefined;
  };

  const keyOf = (node: Node, key: Field): Value => {
    if (node.computed === true) return read(key);
    if (!isNode(key)) return UNKNOWN;
    return key.type === 'Identifier' && isString(key.name) ? key.name : read(key);
  };

  const read = (node: Field): Value => {
    if (!isNode(node)) return UNKNOWN;
    switch (node.type) {
      case 'Literal': {
        const { value } = node;
        return value === null || isString(value) || isBoolean(value) || isNumber(value) ? value : UNKNOWN;
      }
      case 'ChainExpression':
      case 'TSAsExpression':
      case 'TSSatisfiesExpression':
      case 'TSNonNullExpression': return read(node.expression);
      case 'Identifier': {
        if (!isString(node.name) || changed.has(node.name)) return UNKNOWN;
        const count = declared.get(node.name) ?? 0;
        if (count === 0 && node.name === 'args') return args;
        if (count === 0 && node.name === 'undefined') return undefined;
        return count === 1 ? constants.get(node.name)?.() ?? UNKNOWN : UNKNOWN;
      }
      case 'TemplateLiteral': {
        const parts = nodesIn(node.expressions).map(read);
        if (parts.some((part) => !isString(part) && !Number.isFinite(part))) return UNKNOWN;
        const text = nodesIn(node.quasis).map((quasi, index) => {
          const cooked = isNode(quasi.value) ? quasi.value.cooked : '';
          return `${String(cooked)}${index < parts.length ? String(parts[index]) : ''}`;
        }).join('');
        return text.length > MAX_TEXT ? UNKNOWN : text;
      }
      case 'MemberExpression': return memberOf(read(node.object), keyOf(node, node.property));
      case 'LogicalExpression': {
        const left = read(node.left);
        if (left === UNKNOWN) return UNKNOWN;
        const takesRight = node.operator === '??' ? left === null || left === undefined : node.operator === '||' ? !left : Boolean(left);
        return takesRight ? read(node.right) : left;
      }
      case 'ConditionalExpression': {
        const test = read(node.test);
        return test === UNKNOWN ? UNKNOWN : read(test ? node.consequent : node.alternate);
      }
      case 'ArrayExpression': {
        const list: Value[] = [];
        for (const element of Array.isArray(node.elements) ? node.elements : []) {
          if (!isNode(element)) {
            list.push(undefined);
            continue;
          }
          const value = read(element.type === 'SpreadElement' ? element.argument : element);
          if (element.type !== 'SpreadElement') list.push(value);
          else if (Array.isArray(value)) list.push(...value);
          else return UNKNOWN;
          if (list.length > MAX_LIST) return UNKNOWN;
        }
        return list;
      }
      case 'ObjectExpression': {
        const object: Fields = {};
        for (const property of nodesIn(node.properties)) {
          if (property.type === 'SpreadElement') {
            const value = read(property.argument);
            if (isFields(value)) Object.assign(object, value);
            else if (value) return UNKNOWN;
            continue;
          }
          const key = keyOf(property, property.key);
          if (key === UNKNOWN || key === '__proto__') return UNKNOWN;
          object[String(key)] = property.kind === 'init' ? read(property.value) : UNKNOWN;
        }
        return object;
      }
      default: return UNKNOWN;
    }
  };

  const bind = (pattern: Field, value: () => Value) => {
    if (!isNode(pattern)) return;
    if (pattern.type === 'Identifier' && isString(pattern.name)) {
      let state: { value: Value } | null = null;
      constants.set(pattern.name, () => {
        if (!state) {
          state = { value: UNKNOWN };
          state = { value: value() };
        }
        return state.value;
      });
    } else if (pattern.type === 'AssignmentPattern') {
      bind(pattern.left, () => {
        const given = value();
        return given === undefined ? read(pattern.right) : given;
      });
    } else if (pattern.type === 'ObjectPattern') {
      for (const property of nodesIn(pattern.properties)) {
        if (property.type === 'Property') bind(property.value, () => memberOf(value(), keyOf(property, property.key)));
      }
    } else if (pattern.type === 'ArrayPattern' && Array.isArray(pattern.elements)) {
      pattern.elements.forEach((element, index) => bind(element, () => memberOf(value(), index)));
    }
  };

  for (const node of nodes) {
    if (node.type === 'VariableDeclaration') {
      for (const { id, init } of nodesIn(node.declarations)) {
        declare(id);
        if (node.kind === 'const' && isNode(init)) bind(id, () => read(init));
      }
    } else if (FUNCTIONS.has(node.type)) {
      if (node.type !== 'ArrowFunctionExpression') declare(node.id);
      nodesIn(node.params).forEach(declare);
    } else if (node.type === 'CatchClause') {
      declare(node.param);
    } else if (node.type === 'AssignmentExpression' || node.type === 'UpdateExpression' || node.type === 'UnaryExpression') {
      const name = node.type === 'UnaryExpression' && node.operator !== 'delete' ? null : rootName(node.left ?? node.argument);
      if (name) changed.add(name);
    } else if (node.type === 'CallExpression' && isNode(node.callee) && node.callee.type === 'MemberExpression') {
      const name = rootName(node.callee.object) === 'Object' ? rootName(nodesIn(node.arguments)[0]) : null;
      if (name && isNamed(node.callee.property, 'assign')) changed.add(name);
      const list = isNode(node.callee.property) && /^(push|pop|shift|unshift|splice|fill|sort|reverse)$/.test(String(node.callee.property.name)) ? rootName(node.callee.object) : null;
      if (list) changed.add(list);
    }
  }
  return { read, isDeclared: (name: string) => declared.has(name) };
};

type Reader = ReturnType<typeof createReader>;

const modelSource = (value: Value): ModelSource => {
  if (value === UNKNOWN) return { kind: 'script' };
  const model = asNonEmptyString(value);
  return model ? { kind: 'model', model } : { kind: 'session' };
};

const modelSources = (node: Field, reader: Reader): ModelSource[] => {
  if (isNode(node) && node.type === 'ConditionalExpression' && reader.read(node.test) === UNKNOWN) {
    return [...modelSources(node.consequent, reader), ...modelSources(node.alternate, reader)];
  }
  return [modelSource(reader.read(node))];
};

const optionNode = (options: Node | undefined, name: string): Node | null => {
  if (options?.type !== 'ObjectExpression') return null;
  const properties = nodesIn(options.properties);
  if (properties.some((property) => property.type === 'SpreadElement' || property.computed === true)) return null;
  const found = properties.findLast((property) => isNamed(property.key, name));
  return found && isNode(found.value) ? found.value : null;
};

const agentPlan = (call: Node, reader: Reader) => {
  const options = nodesIn(call.arguments)[1];
  const values = options ? reader.read(options) : {};
  if (!isFields(values)) return { sources: [{ kind: 'script' } satisfies ModelSource], phase: UNKNOWN };
  const node = optionNode(options, 'model');
  const inherits = values.forkFrom !== undefined || values.target !== undefined;
  const sources = node ? modelSources(node, reader) : [modelSource(values.model)];
  if (inherits) return { sources: sources.map((source): ModelSource => (source.kind === 'session' ? { kind: 'script' } : source)), phase: values.phase };
  return { sources, phase: values.phase };
};

const mapCall = (node: Node) => {
  const { callee } = node;
  const [callback] = nodesIn(node.arguments);
  if (node.type !== 'CallExpression' || !isNode(callee) || callee.type !== 'MemberExpression' || !isNamed(callee.property, 'map') || !callback) return null;
  return { list: callee.object, callback };
};

const callbackCounts = (call: Node, count: number | null, { read }: Reader) => {
  const counts = new Map<Node, number | null>();
  const list = nodesIn(call.arguments);
  const times = (value: Value) => (count !== null && Array.isArray(value) ? count * value.length : null);
  if (isCallOf(call, 'pipeline')) {
    if (list[1]) counts.set(list[1], times(read(list[0])));
  } else if (isCallOf(call, 'parallel')) {
    const [tasks] = list;
    if (tasks?.type === 'ArrayExpression') for (const task of nodesIn(tasks.elements)) counts.set(task, count);
    const mapped = tasks ? mapCall(tasks) : null;
    if (mapped && isNode(mapped.callback.body)) counts.set(mapped.callback.body, times(read(mapped.list)));
  } else {
    const mapped = mapCall(call);
    if (mapped) counts.set(mapped.callback, times(read(mapped.list)));
  }
  return counts;
};

export const planWorkflowScript = ({ body, typescript }: Pick<WorkflowScript, 'body' | 'typescript'>, args: JsonValue | undefined): PlannedPhase[] => {
  const parsed = parseProgram(body, { typescript });
  if (!parsed.ok) return [];
  const program: Node = JSON.parse(JSON.stringify(parsed.program, (key, value) => (key === 'loc' ? undefined : value)));
  const nodes = everyNode(program);
  const reader = createReader(nodes, args === undefined ? {} : args);
  const agentCalls = nodes.filter((node) => isCallOf(node, 'agent')).length;
  if (reader.isDeclared('agent') || nodes.filter((node) => isNamed(node, 'agent')).length !== agentCalls) return [];

  const plan = new Map<string | null, PlannedPhase>();
  const add = (call: Node, count: number | null, ambient: string | null) => {
    const { sources, phase: given } = agentPlan(call, reader);
    const phase = given === undefined ? ambient : asNonEmptyString(given)?.trim() ?? null;
    const entry = plan.get(phase) ?? { phase, models: [], sessionModel: false, scriptModel: false, agents: 0 };
    for (const source of sources) {
      if (source.kind === 'session') entry.sessionModel = true;
      else if (source.kind === 'script') entry.scriptModel = true;
      else if (!entry.models.includes(source.model)) entry.models.push(source.model);
    }
    entry.agents = entry.agents === null || count === null ? null : entry.agents + count;
    plan.set(phase, entry);
  };
  const visit = (node: Node, count: number | null, ambient: string | null, counts: ReadonlyMap<Node, number | null>) => {
    const own = counts.get(node);
    const inside = own !== undefined ? own : FUNCTIONS.has(node.type) || REPEATS_OR_SKIPS.has(node.type) ? null : count;
    if (isCallOf(node, 'agent')) add(node, inside, ambient);
    const next = node.type === 'CallExpression' ? new Map([...counts, ...callbackCounts(node, inside, reader)]) : counts;
    for (const child of childrenOf(node)) visit(child, inside, ambient, next);
  };

  const phaseCallOf = (statement: Node) => {
    const expression = statement.type === 'ExpressionStatement' ? statement.expression : null;
    return isNode(expression) && isCallOf(expression, 'phase') ? expression : null;
  };
  const statements = nodesIn(program.body);
  const phasesInOrder = nodes.filter((node) => isCallOf(node, 'phase')).length === statements.filter(phaseCallOf).length;
  let current: string | null = null;
  for (const statement of statements) {
    const call = phaseCallOf(statement);
    if (call) {
      current = asNonEmptyString(reader.read(nodesIn(call.arguments)[0]))?.trim() ?? null;
      continue;
    }
    const definesFunction = statement.type === 'FunctionDeclaration'
      || nodesIn(statement.declarations).some(({ init }) => isNode(init) && FUNCTIONS.has(init.type));
    visit(statement, 1, phasesInOrder && !definesFunction ? current : null, new Map());
  }
  return [...plan.values()];
};
