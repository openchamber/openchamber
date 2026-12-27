import { z } from 'zod';
import type { ControlInput } from '../openchamber-control/contracts.js';
import { isRecord, isString } from '../shared/guards.js';
import type { JsonObject as Fields, JsonValue } from '../shared/json-values.js';

type Value = JsonValue | undefined;

export interface AcceptedInput {
  input: ControlInput;
  note?: string;
}

const PAGE_MAX = 50;
const SQUAD_ROUTING = ['action', 'squadId', 'squad', 'directory', 'projectId', 'sessionId', 'directionId'];
const SQUAD_ACTIONS_WITHOUT_INPUT = ['squad.list', 'squad.status', 'squad.pause', 'squad.resume', 'squad.stop', 'squad.close'];
const ADDRESSES = ['task', 'tasks', 'agent', 'role', 'group'];
const TASK_FIELDS = ['key', 'brief', 'title', 'role', 'worker', 'area', 'dependsOn', 'dependencyConditions', 'resources', 'phases', 'acceptance', 'requireAcceptance', 'verifies', 'maxRework', 'followUp', 'budget'];
const WAIT_ARGS = ['minutes', 'hours', 'code', 'note', 'url'];
const USAGE_PROVIDERS = new Map(Object.entries({ 'claude-agent': 'claude', anthropic: 'claude', openai: 'codex' }));

const givenSchema = z.record(z.string(), z.json().optional());
const isFields = (value: Value): value is Fields => isRecord(value);

const parsed = (value: Value): Value => {
  if (!isString(value) || !/^\s*[[{]/.test(value)) return value;
  try { return JSON.parse(value); } catch { return value; }
};

const rename = (fields: Fields, from: string, to: string) => {
  if (fields[from] === undefined || fields[to] !== undefined) return;
  fields[to] = fields[from];
  delete fields[from];
};

const take = (fields: Fields, names: readonly string[]) => {
  const taken: Fields = {};
  for (const name of names) {
    if (fields[name] === undefined) continue;
    taken[name] = fields[name];
    delete fields[name];
  }
  return taken;
};

const eachRecord = (value: Value, change: (fields: Fields) => Fields) => {
  const list = parsed(value);
  return Array.isArray(list) ? list.map((item) => (isFields(item) ? change({ ...item }) : item)) : value;
};

const asLines = (value: Value) => (Array.isArray(value) && value.every(isString) ? value.join('\n') : value);

const taskFields = (fields: Fields) => {
  if (fields.acceptance !== undefined) fields.acceptance = asLines(fields.acceptance);
  for (const name of ['areas', 'areaId', 'map']) rename(fields, name, 'area');
  if (isString(fields.dependsOn)) fields.dependsOn = [fields.dependsOn];
  return fields;
};

const squadFields = (action: string, squad: Fields) => {
  if (action !== 'squad.message') rename(squad, 'task', action === 'squad.enqueue' ? 'tasks' : 'key');
  if (isFields(squad.tasks)) squad.tasks = [squad.tasks];
  if ((action === 'squad.enqueue' || action === 'squad.configure') && squad.tasks === undefined && squad.key !== undefined) {
    squad.tasks = [take(squad, TASK_FIELDS)];
  }
  if (squad.tasks !== undefined && action !== 'squad.message') squad.tasks = eachRecord(squad.tasks, taskFields);
  if (action === 'squad.message') {
    rename(squad, 'message', 'text');
    rename(squad, 'body', 'text');
    rename(squad, 'key', 'task');
    const address = take(squad, ADDRESSES);
    if (squad.to === undefined && Object.keys(address).length > 0) squad.to = address;
    if (isString(squad.to)) squad.to = { task: squad.to };
    if (Array.isArray(squad.to)) squad.to = { tasks: squad.to };
  }
  if (action === 'squad.knowledge') {
    for (const name of ['text', 'fact', 'facts', 'note']) rename(squad, name, 'knowledge');
    if (isString(squad.knowledge)) squad.knowledge = [squad.knowledge];
  }
  if (action === 'squad.answer' && squad.decision === undefined) rename(squad, 'text', 'answer');
  if (action === 'squad.accept') squad.reason ??= 'Accepted by the owner';
  if (['squad.knowledge', 'squad.messages', 'squad.result'].includes(action) && Number(squad.limit) > PAGE_MAX) squad.limit = PAGE_MAX;
  return squad;
};

const nestSquad = (action: string, given: Fields): AcceptedInput => {
  const squad = parsed(given.squad);
  if (squad !== undefined && !isFields(squad)) return { input: given };
  const input = { ...given };
  const flat = take(input, Object.keys(given).filter((name) => !SQUAD_ROUTING.includes(name)));
  const nested = squadFields(action, { ...flat, ...squad });
  if (Object.keys(nested).length > 0) input.squad = nested;
  if (action !== 'squad.create' || input.directionId === undefined) return { input };
  const { directionId } = take(input, ['directionId']);
  return { input, note: `The squad is not linked to a track yet. Link it with lead.digest tracks:[{id:${JSON.stringify(directionId)},squadIds:["<squadId>"]}].` };
};

const MAP_FIELDS = ['title', 'files', 'rules', 'run', 'traps', 'commit', 'replace', 'checked'];

const mapFile = (file: JsonValue): JsonValue => {
  if (!isString(file)) return isFields(file) ? renamed(file, 'description', 'what') : file;
  const split = file.indexOf(': ');
  return split < 0 ? file : { path: file.slice(0, split), what: file.slice(split + 2) };
};

const renamed = (fields: Fields, from: string, to: string) => {
  const next = { ...fields };
  rename(next, from, to);
  return next;
};

const mapFields = (input: Fields) => {
  for (const name of ['areaId', 'areas', 'id']) rename(input, name, 'area');
  const map = parsed(input.map);
  if (map !== undefined && !isFields(map)) return input;
  const merged = { ...take(input, MAP_FIELDS), ...map };
  const files = parsed(merged.files);
  if (Array.isArray(files)) merged.files = files.map(mapFile);
  if (merged.run !== undefined) merged.run = asLines(merged.run);
  if (isString(merged.traps)) merged.traps = [merged.traps];
  if (Object.keys(merged).length > 0) input.map = merged;
  return input;
};

const areaFields = (input: Fields) => {
  for (const name of ['areaId', 'areas']) rename(input, name, 'area');
  input.area = parsed(input.area);
  if (input.area === undefined) delete input.area;
  return input;
};

const LAND_NAMES = Object.entries({ dir: 'directory', path: 'directory', copy: 'directory', worktree: 'directory', commitMessage: 'message', commit: 'message', arguments: 'args' });

const landFields = (given: Value): Value => {
  const land = parsed(given);
  if (!isFields(land)) return land;
  const fields = { ...land };
  for (const [from, to] of LAND_NAMES) rename(fields, from, to);
  if (isString(fields.args)) fields.args = parsed(fields.args) ?? null;
  return fields;
};

const reportFields = (given: Fields) => {
  const input = given.land === undefined ? given : { ...given, land: landFields(given.land) };
  const map = parsed(input.map);
  if (!isFields(map)) return input;
  const learned = { ...map };
  for (const name of ['missing', 'wrong']) if (isString(learned[name])) learned[name] = [learned[name]];
  return { ...input, map: learned };
};

const closing = (fields: Fields) => {
  rename(fields, 'closed', 'close');
  return fields;
};

const questionFields = (question: Fields) => {
  closing(question);
  question.options = eachRecord(question.options, (option) => {
    rename(option, 'description', 'effect');
    if (option.recommended === true) question.recommended ??= option.label;
    delete option.recommended;
    return option;
  });
  if (question.options === undefined) delete question.options;
  return question;
};

const leadFields = (input: Fields) => {
  if (input.strands !== undefined) input.strands = eachRecord(input.strands, closing);
  if (input.tracks !== undefined) input.tracks = eachRecord(input.tracks, closing);
  if (input.questions !== undefined) input.questions = eachRecord(input.questions, questionFields);
  return input;
};

const BOARD_ITEM_NAMES = ['id', 'itemId', 'sessionId', 'squadId', 'runId'];

const boardFields = (input: Fields) => {
  rename(input, 'items', 'judged');
  rename(input, 'ids', 'judged');
  const judged = parsed(input.judged);
  const named = BOARD_ITEM_NAMES.find((name) => isString(input[name]));
  if (named && input.item === undefined && judged === undefined) rename(input, named, 'item');
  if (Array.isArray(input.item) && input.item.length === 1) [input.item] = input.item;
  if (judged !== undefined) input.judged = isString(judged) ? judged.split(/[\s,]+/).filter(Boolean) : judged;
  return input;
};

const LANDING_FIELDS = ['branch', 'proof', 'command', 'minutes', 'copies', 'parallel', 'directory', 'off'];

const landingFields = (input: Fields) => {
  const landing = parsed(input.landing);
  const named = BOARD_ITEM_NAMES.find((name) => isString(input[name]));
  if (named && input.item === undefined && input.decision !== undefined) rename(input, named, 'item');
  if (input.item !== undefined || (landing !== undefined && !isFields(landing))) return input;
  const merged = { ...take(input, LANDING_FIELDS), ...landing };
  if (Object.keys(merged).length > 0) input.landing = merged;
  return input;
};

const CAP_FIELDS = ['tokens', 'dollars', 'off'];

const budgetFields = (input: Fields) => {
  const cap = parsed(input.cap);
  const named = BOARD_ITEM_NAMES.find((name) => isString(input[name]));
  if (named && input.item === undefined && input.budget !== undefined) rename(input, named, 'item');
  if (input.item !== undefined) rename(input, 'tokens', 'budget');
  if (input.item !== undefined || (cap !== undefined && !isFields(cap))) return input;
  const merged = { ...take(input, CAP_FIELDS), ...cap };
  if (Object.keys(merged).length > 0) input.cap = merged;
  return input;
};

const waitFields = (input: Fields) => {
  rename(input, 'kind', 'source');
  const args = parsed(input.args);
  if (args !== undefined && !isFields(args)) return input;
  if (isString(input.source) && input.source.includes('/')) {
    delete input.label;
    delete input.note;
    const merged = { ...take(input, WAIT_ARGS), ...args };
    if (Object.keys(merged).length > 0) input.args = merged;
    return input;
  }
  rename(input, 'label', 'note');
  const merged = { ...take(input, input.source === 'pr' ? WAIT_ARGS.filter((name) => name !== 'url') : WAIT_ARGS), ...args };
  rename(merged, 'label', 'note');
  if (input.source !== 'timer') delete merged.note;
  if (Object.keys(merged).length > 0) input.args = merged;
  return input;
};

const messageFields = (input: Fields) => {
  if (Number.isInteger(input.last)) {
    input.limit ??= input.last;
    delete input.last;
  }
  if (input.limit === undefined) return input;
  if (input.last === true) delete input.last;
  if (input.lastAssistant === true) {
    input.role = 'assistant';
    delete input.lastAssistant;
  }
  return input;
};

const modelFields = (input: Fields) => {
  const [model, variant, ...rest] = isString(input.model) ? input.model.split('#') : [];
  if (!model || !variant || rest.length > 0) return input;
  return { ...input, model, variant: input.variant ?? variant };
};

const usageFields = (input: Fields) => {
  rename(input, 'provider', 'providerId');
  if (isString(input.providerId)) input.providerId = USAGE_PROVIDERS.get(input.providerId) ?? input.providerId;
  return input;
};

const memoryFields = (input: Fields) => {
  rename(input, 'content', 'body');
  rename(input, 'id', 'memoryId');
  if (input.scope === 'user') input.scope = 'global';
  if (input.type === 'user' || input.type === 'feedback') input.type = 'preference';
  return input;
};

const nameFields = (input: Fields) => {
  rename(input, 'name', 'title');
  return input;
};

const watchFields = (input: Fields) => {
  rename(input, 'provider', 'providerId');
  return input;
};

const REWRITES = new Map<string, (input: Fields) => Fields>(Object.entries({
  'lead.board': boardFields,
  'lead.landing': landingFields,
  'lead.budget': budgetFields,
  'lead.brief': leadFields,
  'lead.digest': leadFields,
  'wait.start': waitFields,
  'watch.start': watchFields,
  'work.name': nameFields,
  'usage.read': usageFields,
  'session.messages': messageFields,
  'session.create': (input) => modelFields(areaFields(input)),
  'map.write': mapFields,
  'map.read': areaFields,
  'report.send': reportFields,
  'session.send': modelFields,
  'session.fork': modelFields,
  'memory.save': memoryFields,
  'memory.read': memoryFields,
  'memory.list': memoryFields,
  'memory.delete': memoryFields,
}));

export const acceptInput = (action: string, given: ControlInput): AcceptedInput => {
  const read = givenSchema.safeParse(given);
  if (!read.success) return { input: given };
  if (action.startsWith('squad.') && !SQUAD_ACTIONS_WITHOUT_INPUT.includes(action)) return nestSquad(action, read.data);
  const rewrite = REWRITES.get(action);
  return { input: rewrite ? rewrite(read.data) : given };
};
