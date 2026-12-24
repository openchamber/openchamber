import { z } from 'zod';
import { createLibrary, createParser, defineComponent, evaluateRoot, tokenize, type ElementNode, type OpenUIError, type ParseResult } from '@openuidev/lang-core';
import type { GuestBlockContribution } from '@openchamber/sdk';
import { isRecord } from '@/lib/utils';
import { STRAY_QUOTE_ERROR, escapeStrayQuotes } from './strayQuote';
import { closeDanglingCalls } from './danglingCall';
import { recoverReply } from './recoverReply';
import { addMissingRoot } from './missingRoot';
import { protectLiteralExtensionArgs } from './literalExtensionArgs';


export const tones = ['neutral', 'info', 'success', 'warning', 'error'] as const;
const tone = z.enum(tones);
const json = z.json();
export type BlockValue = z.infer<typeof json>;
const nodes = z.array(json);
const history = z.array(z.number().nullable()).min(1);

const choiceOptionObject = z.object({ label: z.string(), description: z.string().optional() });
export const choiceOption = z.union([
  z.string().transform((label) => ({ label, description: undefined })),
  choiceOptionObject,
]);

export const blockProps = {
  Stack: z.object({ children: nodes }),
  Row: z.object({ children: nodes }),
  Card: z.object({ title: z.string(), children: nodes }),
  Tabs: z.object({ tabs: nodes }),
  Tab: z.object({ label: z.string(), children: nodes }),
  Text: z.object({ markdown: z.string() }),
  Badge: z.object({ label: z.string(), tone: tone.optional() }),
  Callout: z.object({ markdown: z.string(), tone: tone.optional(), title: z.string().optional() }),
  KeyValue: z.object({
    items: z.array(z.object({ label: z.string(), value: z.union([z.string(), z.number()]) })),
  }),
  Table: z.object({
    columns: z.array(z.string()),
    rows: z.array(z.array(z.union([z.string(), z.number(), history]))),
  }),
  Steps: z.object({
    items: z.array(z.object({
      title: z.string(),
      markdown: z.string().optional(),
      status: z.enum(['done', 'current', 'todo', 'blocked']).optional(),
      duration: z.string().optional(),
    })),
    direction: z.enum(['column', 'row']).optional(),
  }),
  BarChart: z.object({ labels: z.array(z.string()), series: nodes, unit: z.string().optional(), whole: z.boolean().optional() }),
  LineChart: z.object({ labels: z.array(z.string()), series: nodes, unit: z.string().optional() }),
  Heatmap: z.object({ labels: z.array(z.string()).min(1), series: nodes.min(1), unit: z.string().optional() }),
  Waterfall: z.object({
    startLabel: z.string(), start: z.number(),
    changes: z.array(z.object({ label: z.string(), delta: z.number() })).min(1),
    endLabel: z.string(), unit: z.string().optional(),
  }),
  Gantt: z.object({
    tasks: z.array(z.object({ label: z.string(), start: z.number(), end: z.number() })
      .refine((task) => task.end >= task.start)).min(1),
    unit: z.string().optional(),
  }),
  Series: z.object({ name: z.string(), values: z.array(z.number().nullable()) }),
  Stat: z.object({ label: z.string(), value: z.union([z.string(), z.number()]), delta: z.string().optional(), tone: tone.optional(), history: history.optional() }),
  Progress: z.object({ label: z.string(), value: z.number(), max: z.number().positive().optional() }),
  Choice: z.object({
    name: z.string(),
    options: z.array(z.union([z.string(), choiceOptionObject])),
    label: z.string().optional(),
    multiple: z.boolean().optional(),
    value: z.union([z.string(), z.array(z.string())]).optional(),
  }),
  Input: z.object({
    name: z.string(),
    label: z.string().optional(),
    placeholder: z.string().optional(),
    multiline: z.boolean().optional(),
    value: z.string().optional(),
  }),
  DateInput: z.object({
    name: z.string(),
    label: z.string().optional(),
    time: z.boolean().optional(),
    value: z.string().regex(/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/).optional(),
  }),
  Slider: z.object({
    name: z.string(),
    min: z.number(),
    max: z.number(),
    label: z.string().optional(),
    step: z.number().positive().optional(),
    value: z.number().optional(),
    unit: z.string().optional(),
  }).refine((slider) => slider.max > slider.min),
  Details: z.object({ title: z.string(), children: nodes }),
  Button: z.object({ label: z.string(), variant: z.enum(['primary', 'secondary']).optional(), value: z.string().optional() }),
};

export type BlockName = keyof typeof blockProps;
// SAFETY: `Object.keys` of the literal `blockProps` lists exactly its keys, and there is at least one.
const blockNames = Object.keys(blockProps) as [BlockName, ...BlockName[]];
export const blockName = z.enum(blockNames);

export const blockNode = z.object({
  type: z.literal('element'),
  typeName: z.string(),
  partial: z.boolean().optional(),
  props: z.record(z.string(), json),
});

const Text = defineComponent({ name: 'Text', description: '', props: blockProps.Text, component: null });
const Badge = defineComponent({ name: 'Badge', description: '', props: blockProps.Badge, component: null });
const Callout = defineComponent({ name: 'Callout', description: '', props: blockProps.Callout, component: null });
const KeyValue = defineComponent({ name: 'KeyValue', description: '', props: blockProps.KeyValue, component: null });
const Table = defineComponent({ name: 'Table', description: 'a numeric array in a cell draws a sparkline', props: blockProps.Table, component: null });
const Stat = defineComponent({ name: 'Stat', description: 'delta like "+12%"; history draws a sparkline, only use measured values', props: blockProps.Stat, component: null });
const Progress = defineComponent({ name: 'Progress', description: 'max defaults to 100', props: blockProps.Progress, component: null });
const Steps = defineComponent({
  name: 'Steps',
  description: 'steps joined by a line; status marks execution progress',
  props: blockProps.Steps,
  component: null,
});
const Series = defineComponent({ name: 'Series', description: 'one value per label; null = no data', props: blockProps.Series, component: null });
const BarChart = defineComponent({
  name: 'BarChart',
  description: 'categories; whole: one series of parts with total and shares (donut for a few distinct parts). Give the unit once',
  props: blockProps.BarChart.extend({ series: z.array(Series.ref) }),
  component: null,
});
const LineChart = defineComponent({
  name: 'LineChart',
  description: 'values over time; one series draws as an area',
  props: blockProps.LineChart.extend({ series: z.array(Series.ref) }),
  component: null,
});
const Heatmap = defineComponent({
  name: 'Heatmap', description: 'labels are columns, each Series is a row; null leaves a gap',
  props: blockProps.Heatmap.extend({ series: z.array(Series.ref) }), component: null,
});
const Waterfall = defineComponent({
  name: 'Waterfall', description: 'signed changes from start; the final total is calculated',
  props: blockProps.Waterfall, component: null,
});
const Gantt = defineComponent({
  name: 'Gantt', description: 'parallel tasks, numeric start and end offsets from the same origin',
  props: blockProps.Gantt, component: null,
});

const Choice = defineComponent({
  name: 'Choice',
  description: 'name keys the answer (the chosen labels); add a description where a label alone leaves its meaning unclear; value preselects: a label, with multiple a list of labels',
  props: blockProps.Choice,
  component: null,
});
const Input = defineComponent({
  name: 'Input',
  description: 'name keys the answer; value prefills it',
  props: blockProps.Input,
  component: null,
});
const DateInput = defineComponent({
  name: 'DateInput',
  description: 'name keys the answer: YYYY-MM-DD, with time YYYY-MM-DDTHH:mm; value prefills it',
  props: blockProps.DateInput,
  component: null,
});
const Slider = defineComponent({
  name: 'Slider',
  description: 'name keys the answer, a number; value is where it starts',
  props: blockProps.Slider,
  component: null,
});
const Button = defineComponent({
  name: 'Button',
  description: 'value = the item it decides; primary = your pick, one per decision',
  props: blockProps.Button,
  component: null,
});

const leaf = z.union([
  Text.ref, Badge.ref, Callout.ref, KeyValue.ref, Table.ref, Steps.ref, BarChart.ref, LineChart.ref,
  Heatmap.ref, Waterfall.ref, Gantt.ref,
  Stat.ref, Progress.ref, Choice.ref, Input.ref, DateInput.ref, Slider.ref, Button.ref,
]);

// external: https://github.com/thesysdev/openui/tree/main/packages/lang-core Child references do not enforce parent nesting; guidance defines it.
const Row = defineComponent({
  name: 'Row',
  description: 'side by side, wraps',
  props: blockProps.Row.extend({ children: z.array(leaf) }),
  component: null,
});
const Details = defineComponent({
  name: 'Details',
  description: 'collapsed until opened: detail not every reader needs',
  props: blockProps.Details.extend({ children: z.array(z.union([leaf, Row.ref])) }),
  component: null,
});
const Card = defineComponent({
  name: 'Card',
  description: 'title: inline Markdown, "" for none',
  props: blockProps.Card.extend({ children: z.array(z.union([leaf, Row.ref, Details.ref])) }),
  component: null,
});
const Tab = defineComponent({
  name: 'Tab',
  description: '',
  props: blockProps.Tab.extend({ children: z.array(z.union([leaf, Card.ref, Row.ref, Details.ref])) }),
  component: null,
});
const Tabs = defineComponent({
  name: 'Tabs',
  description: '',
  props: blockProps.Tabs.extend({ tabs: z.array(Tab.ref) }),
  component: null,
});
const Stack = defineComponent({
  name: 'Stack',
  description: 'the root',
  props: blockProps.Stack.extend({ children: z.array(z.union([leaf, Card.ref, Row.ref, Tabs.ref, Details.ref])) }),
  component: null,
});

const components = [
  Stack, Row, Card, Tabs, Tab, Details, Text, Badge, Callout, KeyValue, Table, Stat, Progress, Steps, BarChart, LineChart, Series,
  Heatmap, Waterfall, Gantt, Choice, Input, DateInput, Slider, Button,
];

export const uiBlockLibrary = createLibrary({ components, root: 'Stack' });

const evaluationLibrary = createLibrary({ components: [] });

const parser = createParser(uiBlockLibrary.toJSONSchema(), 'Stack');

export type ExtensionBlock = GuestBlockContribution & {
  nodeId?: string | null;
  guestId: string;
};

export type ExtensionBlocks = ReadonlyMap<string, ExtensionBlock>;
export const NO_EXTENSION_BLOCKS: ExtensionBlocks = new Map();

export type ChatExtensionBlocks = { blocks: ExtensionBlocks; unread: string | null };

export const collectExtensionBlocks = (blocks: readonly ExtensionBlock[]): ExtensionBlocks => {
  const collected = new Map<string, ExtensionBlock>();
  for (const block of blocks) {
    if (block.name in blockProps || collected.has(block.name)) {
      console.warn(`[ui-blocks] ${block.guestId}: the block "${block.name}" is already taken and was left out`);
      continue;
    }
    collected.set(block.name, block);
  }
  return collected.size > 0 ? collected : NO_EXTENSION_BLOCKS;
};

const extensionBlockProps = (block: ExtensionBlock) => z.object(Object.fromEntries(
  block.args.map((arg) => [arg, (block.jsonArgs?.includes(arg) ? json : z.string()).optional()]),
));

const extendedParsers = new WeakMap<ExtensionBlocks, typeof parser>();

const parserFor = (blocks: ExtensionBlocks): typeof parser => {
  if (blocks.size === 0) return parser;
  let extended = extendedParsers.get(blocks);
  if (!extended) {
    const extra = [...blocks.values()].map((block) => defineComponent({
      name: block.name,
      description: block.description,
      props: extensionBlockProps(block),
      component: null,
    }));
    const schema = createLibrary({ components: [...components, ...extra], root: 'Stack' }).toJSONSchema();
    for (const block of blocks.values()) {
      const props = schema.$defs?.[block.name]?.properties ?? {};
      for (const [arg, prop] of Object.entries(props)) {
        if (!block.jsonArgs?.includes(arg) && isRecord(prop)) props[arg] = { ...prop, default: null };
      }
    }
    extended = createParser(schema, 'Stack');
    extendedParsers.set(blocks, extended);
  }
  return extended;
};

export type UiBlockParse =
  | { kind: 'empty' }
  | { kind: 'ready'; root: BlockValue; dropped: string[]; unused: string[] }
  | { kind: 'invalid'; errors: string[] };

function displaySignature(component: string) {
  const name = blockName.safeParse(component);
  return name.success && !ANSWER_COMPONENTS.has(component) ? blockProps[name.data].keyof().options : undefined;
}

export function parseUiBlock(source: string, complete: boolean, salvage = false, extensions: ExtensionBlocks = NO_EXTENSION_BLOCKS, addRoot: boolean | 'later' = true): UiBlockParse {
  const parsed = parseProgram(source, complete, salvage, extensions);
  if (!complete) return parsed;
  const errors = parseProblems(parsed);
  const closed = errors.includes(INCOMPLETE_ERROR) && withoutComments(source) !== null ? closeDanglingCalls(source.trimEnd()) : null;
  if (closed !== null) {
    const repaired = parseProgram(closed, complete, salvage, extensions);
    if (repaired.kind === 'ready' && !repaired.dropped.length) return repaired;
  }
  const checkObject = salvage && source.includes('{') && source.includes(':') && withoutComments(source) === null;
  const escaped = errors.length || checkObject ? escapeStrayQuotes(source) : null;
  const quoteResult = escaped ? parseProgram(escaped.source, true, salvage, extensions) : null;
  if (salvage && (errors.length || escaped?.paired)) {
    const candidate = escaped?.paired ? escaped.source : source;
    if (withoutComments(candidate) !== null && !asksSomething(candidate)) {
      const normalized = errors.length ? recoverReply(candidate, displaySignature) : null;
      const result = normalized ? parseProgram(normalized, true, false, extensions) : escaped?.paired ? quoteResult : null;
      if (result?.kind === 'ready' && !result.dropped.length && !result.unused.length && !answeringFrame(result.root, extensions)) {
        return result;
      }
    }
  }
  const code = addRoot && parsed.kind === 'invalid' ? withoutComments(source) : null;
  const rooted = code === null || hasFence(code) ? null : addMissingRoot(code);
  if (rooted !== null) {
    const repaired = parseProgram(rooted, complete, salvage, extensions);
    if (repaired.kind === 'ready' && !repaired.dropped.length && !repaired.unused.length) return addRoot === 'later' ? { kind: 'empty' } : repaired;
  }
  if (!errors.length && checkObject && quoteResult?.kind === 'ready' && !quoteResult.dropped.length) {
    return { kind: 'invalid', errors: [STRAY_QUOTE_ERROR] };
  }
  if (!quoteResult || !errors.length) return parsed;
  const remaining = parseProblems(quoteResult);
  if (remaining.includes(INCOMPLETE_ERROR)) return parsed;
  const unmatched = [...remaining];
  const unchanged = errors.every((error) => {
    const at = unmatched.indexOf(error);
    if (at !== -1) unmatched.splice(at, 1);
    return at !== -1;
  });
  if (unchanged) return parsed;
  const problems = [STRAY_QUOTE_ERROR, ...remaining];
  return parsed.kind === 'ready' ? { ...parsed, dropped: problems } : { kind: 'invalid', errors: problems };
}

const parseProblems = (parsed: UiBlockParse): string[] => {
  if (parsed.kind === 'invalid') return parsed.errors;
  return parsed.kind === 'ready' ? parsed.dropped : [];
};

const INCOMPLETE_ERROR = 'The block ends in the middle of a statement';

function parseProgram(source: string, complete: boolean, salvage: boolean, extensions: ExtensionBlocks): UiBlockParse {
  const result = parserFor(extensions).parse(source);
  const errors = result.meta.errors
    .filter((error) => !(error.component === 'Details' && error.path === '/children' && error.code === 'missing-required'))
    .map((error) => [error.component, error.path].filter(Boolean).join(' ') + `: ${error.message}`);
  const namedError = complete ? namedArgumentError(source, result.meta) : null;
  const unused: string[] = [];
  if (complete) {
    if (result.meta.unresolved.length) errors.push(`Undefined names: ${result.meta.unresolved.join(', ')}`);
    unused.push(...result.meta.orphaned);
    const unusable: string[] = [];
    if (result.meta.incomplete) unusable.push(INCOMPLETE_ERROR);
    if (Object.keys(result.stateDeclarations).length || result.queryStatements.length || result.mutationStatements.length) {
      unusable.push('State, queries and mutations are not supported');
    }
    if (result.root?.typeName !== 'Stack') unusable.push('The block needs root = Stack([...])');
    if (namedError) errors.splice(0, errors.length, namedError);
    if (unusable.length || (errors.length && !salvage)) return { kind: 'invalid', errors: [...errors, ...unusable] };
  }
  if (!result.root || result.root.typeName !== 'Stack') return { kind: 'empty' };
  let root = protectLiteralExtensionArgs(result.root, extensions);
  const hasDynamicProps = root.hasDynamicProps;
  if (!complete) {
    return hasDynamicProps ? { kind: 'empty' } : { kind: 'ready', root: toBlockValue(root), dropped: [], unused };
  }
  if (hasDynamicProps) {
    const evaluationErrors: OpenUIError[] = [];
    const evaluated = evaluateRoot({ ...result, root }, {
      library: evaluationLibrary,
      store: null,
      errors: evaluationErrors,
      ctx: { getState: () => undefined, resolveRef: () => undefined },
    });
    if (evaluationErrors.length || !evaluated) return { kind: 'invalid', errors: ['An expression in the block could not be evaluated'] };
    root = evaluated;
  }
  const tree = toBlockValue(root);
  const treeErrors: string[] = [];
  const kept = soundNode(tree, treeErrors, extensions);
  const problems = namedError ? errors : [...errors, ...treeErrors];
  if (!problems.length) return { kind: 'ready', root: tree, dropped: [], unused };
  // external: https://github.com/thesysdev/openui/tree/main/packages/lang-core Expressions over broken names can evaluate to invented values, so expression blocks cannot be salvaged.
  if (!salvage || !kept || hasDynamicProps || !canDropParts(source, kept)) return { kind: 'invalid', errors: problems };
  return { kind: 'ready', root: kept, dropped: problems, unused };
}

// external: https://github.com/thesysdev/openui/tree/main/packages/lang-core Token kinds are not exported; derive them with the tokenizer.
const tokenKind = (text: string) => tokenize(text)[0].t;
const NEWLINE = tokenKind('\n');
const CALL_OPEN = tokenKind('(');
const COMMA = tokenKind(',');
const COLON = tokenKind(':');
const IDENTIFIER = tokenKind('name');
const ARRAY_OPEN = tokenKind('[');
const OBJECT_OPEN = tokenKind('{');
const OPENERS = new Set([CALL_OPEN, ARRAY_OPEN, OBJECT_OPEN]);
const OPENER_OF = new Map([[tokenKind(')'), CALL_OPEN], [tokenKind(']'), ARRAY_OPEN], [tokenKind('}'), OBJECT_OPEN]]);
const TYPE_NAME = tokenKind('Name');
const ANSWER_COMPONENTS = new Set(['Choice', 'Input', 'DateInput', 'Slider', 'Button']);
const ANSWER_CALL = /\b(?:Choice|Input|DateInput|Slider|Button)(?:\s|(?:#|\/\/)[^\n]*)*\(/;

const AFTER_STRING = /^\s*(?:$|#|[,)\]}:?+\-*/%=!<>&|.])/;

// external: https://github.com/thesysdev/openui/tree/main/packages/lang-core The parser drops `//` and `#` comments outside strings before it tokenizes (`stripComments`, not exported), with a string carried across lines. Returns null when a string runs into more text or never closes: a stray quote reads like that, and can hide a real call inside a string.
function withoutComments(source: string): string | null {
  const lines: string[] = [];
  let quote: string | null = null;
  for (const line of source.split('\n')) {
    let end = line.length;
    for (let index = 0; index < end; index += 1) {
      const char = line[index];
      if (quote) {
        if (char === '\\') index += 1;
        else if (char === quote) {
          if (!AFTER_STRING.test(line.slice(index + 1))) return null;
          quote = null;
        }
      } else if (char === '"' || char === "'") quote = char;
      else if (char === '#' || line.startsWith('//', index)) end = index;
    }
    lines.push(line.slice(0, end));
  }
  return quote ? null : lines.join('\n');
}

// external: https://github.com/thesysdev/openui/tree/main/packages/lang-core The parser keeps only fenced code when the source holds a fence outside double-quoted strings (`stripFences`, not exported); this scans the same way.
function hasFence(source: string): boolean {
  let quoted = false;
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (quoted) {
      if (char === '\\') index += 1;
      else if (char === '"') quoted = false;
    } else if (char === '"') quoted = true;
    else if (source.startsWith('```', index)) return true;
  }
  return false;
}

// external: https://github.com/thesysdev/openui/tree/main/packages/lang-core Broken parents lose their children in the parsed tree, so salvage checks the source for fields. It reads the source as the parser does: a string is one token, so text that names a component is not a call. Source with a fence outside strings, and source whose quotes look wrong, fall back to the plain text match, which reads across comments the parser drops between a name and its `(`.
function asksSomething(source: string): boolean {
  const code = hasFence(source) ? null : withoutComments(source);
  if (code === null) return ANSWER_CALL.test(source);
  const tokens = tokenize(code).filter((token) => token.t !== NEWLINE);
  return tokens.some((token, index) => token.t === TYPE_NAME && ANSWER_COMPONENTS.has(String(token.v)) && tokens[index + 1]?.t === CALL_OPEN);
}

const canDropParts = (source: string, kept: BlockValue): boolean => (
  !asksSomething(source) && (childSlots.safeParse(blockNode.safeParse(kept).data?.props).data?.children?.length ?? 0) > 0
);

function namedArguments(source: string): string[] {
  const tokens = tokenize(source).filter((token) => token.t !== NEWLINE);
  const open: (typeof CALL_OPEN)[] = [];
  const names = new Set<string>();
  tokens.forEach((token, index) => {
    if (OPENERS.has(token.t)) open.push(token.t);
    else if (OPENER_OF.has(token.t)) {
      if (OPENER_OF.get(token.t) === open.at(-1)) open.pop();
    } else if (token.t === COLON && open.at(-1) === CALL_OPEN && tokens[index - 1]?.t === IDENTIFIER) {
      const before = tokens[index - 2]?.t;
      if (before === CALL_OPEN || before === COMMA) names.add(String(tokens[index - 1].v));
    }
  });
  return [...names];
}

function namedArgumentError(source: string, meta: ParseResult['meta']): string | null {
  const excess = meta.errors.some((error) => error.code === 'excess-args');
  if (!excess && !meta.unresolved.length) return null;
  const named = namedArguments(source);
  if (!excess && !named.some((name) => meta.unresolved.includes(name))) return null;
  return named.length ? `Named arguments aren't supported: pass ${named.join(', ')} by position` : null;
}

function toBlockValue(root: ElementNode): BlockValue {
  return json.parse(JSON.parse(JSON.stringify(root)));
}

const childSlots = z.object({ children: nodes.optional(), tabs: nodes.optional(), series: nodes.optional() });
const chart = z.object({ labels: z.array(z.string()), series: nodes });

function soundNode(value: BlockValue, errors: string[], extensions: ExtensionBlocks): BlockValue | null {
  const node = blockNode.safeParse(value);
  const extension = node.success ? extensions.get(node.data.typeName) : undefined;
  if (extension && node.success) {
    const validArgs = extensionBlockProps(extension).safeParse(node.data.props).success;
    if (node.data.partial) errors.push(`${extension.name} is incomplete`);
    if (!validArgs) errors.push(`${extension.name} has arguments that do not match its signature`);
    return node.data.partial || !validArgs ? null : value;
  }
  const name = blockName.safeParse(node.data?.typeName);
  if (!node.success || !name.success) {
    errors.push('A component in the block is not one of the catalog');
    return null;
  }
  const errorsBefore = errors.length;
  if (node.data.partial) errors.push(`${name.data} is incomplete`);
  if (!blockProps[name.data].safeParse(node.data.props).success) errors.push(`${name.data} has arguments that do not match its signature`);
  const slots = childSlots.safeParse(node.data.props);
  if (!slots.success) {
    errors.push(`${name.data} has child slots that are not lists of components`);
    return null;
  }
  const chartProps = name.data === 'BarChart' || name.data === 'LineChart' || name.data === 'Heatmap' ? chart.safeParse(node.data.props) : null;
  if (chartProps?.success) {
    for (const series of chartProps.data.series) {
      const child = blockNode.safeParse(series).data;
      const count = child?.typeName === 'Series' ? blockProps.Series.safeParse(child.props).data?.values.length : undefined;
      if (count === undefined) {
        errors.push(`${name.data} requires a Series for each data set`);
        continue;
      }
      if (count !== chartProps.data.labels.length) {
        errors.push(`${name.data}: a series has ${count} values for ${chartProps.data.labels.length} labels`);
      }
    }
  }
  const broken = errors.length > errorsBefore;
  const props = { ...node.data.props };
  for (const [slot, children] of Object.entries(slots.data)) {
    props[slot] = (children ?? []).flatMap((child) => soundNode(child, errors, extensions) ?? []);
  }
  return broken ? null : { ...node.data, props };
}

export type BlockField = { name: string; label: string; initial?: string | string[] };

function eachNode(root: BlockValue, visit: (node: z.infer<typeof blockNode>, cardTitle: string) => void, cardTitle = ''): void {
  const node = blockNode.safeParse(root);
  if (!node.success) return;
  const title = node.data.typeName === 'Card' ? blockProps.Card.safeParse(node.data.props).data?.title ?? '' : cardTitle;
  visit(node.data, title);
  const slots = childSlots.safeParse(node.data.props);
  if (!slots.success) return;
  for (const child of [...slots.data.children ?? [], ...slots.data.tabs ?? []]) eachNode(child, visit, title);
}

const fieldOf = (node: z.infer<typeof blockNode>): BlockField | null => {
  const named = (data: { name: string; label?: string }, initial?: string | string[]): BlockField => (
    initial === undefined ? { name: data.name, label: data.label || data.name } : { name: data.name, label: data.label || data.name, initial }
  );
  switch (node.typeName) {
    case 'Choice': { const field = blockProps.Choice.safeParse(node.props); return field.success ? named(field.data, choiceStart(field.data)) : null; }
    case 'Input': { const field = blockProps.Input.safeParse(node.props); return field.success ? named(field.data, field.data.value || undefined) : null; }
    case 'DateInput': { const field = blockProps.DateInput.safeParse(node.props); return field.success ? named(field.data, dateStart(field.data)) : null; }
    case 'Slider': {
      const field = blockProps.Slider.safeParse(node.props);
      return field.success ? named(field.data, String(sliderStart(field.data))) : null;
    }
    default: return null;
  }
};

export const DEFAULT_TIME = '09:00';

const choiceStart = (field: z.infer<typeof blockProps.Choice>): string | string[] | undefined => {
  const labels = new Set(field.options.map((option) => choiceOption.parse(option).label));
  const known = [...new Set([field.value ?? []].flat())].filter((label) => labels.has(label));
  if (!known.length) return undefined;
  return field.multiple ? known : known[0];
};

const dateStart = (field: z.infer<typeof blockProps.DateInput>): string | undefined => {
  if (!field.value) return undefined;
  const date = field.value.slice(0, 10);
  return field.time ? `${date}T${field.value.slice(11, 16) || DEFAULT_TIME}` : date;
};

export function sliderStart(slider: z.infer<typeof blockProps.Slider>): number {
  const step = slider.step ?? 1;
  const wanted = slider.value ?? slider.min + (slider.max - slider.min) / 2;
  const lastStep = Math.floor((slider.max - slider.min) / step);
  const steps = Math.min(lastStep, Math.max(0, Math.round((wanted - slider.min) / step)));
  return Number((slider.min + steps * step).toFixed(10));
}

export function blockFields(root: BlockValue): BlockField[] {
  const fields: BlockField[] = [];
  eachNode(root, (node) => {
    const field = fieldOf(node);
    if (field && !fields.some((known) => known.name === field.name)) fields.push(field);
  });
  return fields;
}

export const startingValues = (fields: readonly BlockField[]): Record<string, string | string[]> => (
  Object.fromEntries(fields.flatMap((field) => (field.initial === undefined ? [] : [[field.name, field.initial]])))
);

export function blockQuestions(root: BlockValue): string[] {
  const questions: string[] = [];
  const seen = new Set<string>();
  eachNode(root, (node, cardTitle) => {
    const field = fieldOf(node);
    if (!field || seen.has(field.name)) return;
    seen.add(field.name);
    questions.push(field.label !== field.name ? field.label : cardTitle.trim() || field.name);
  });
  return questions;
}

export function spokenQuestions(source: string): string {
  const parsed = parseUiBlock(source, true, true);
  if (parsed.kind !== 'ready') return '';
  const lines: string[] = [];
  let lastTitle = '';
  eachNode(parsed.root, (node, title) => {
    const field = fieldOf(node);
    const button = node.typeName === 'Button' ? blockProps.Button.safeParse(node.props).data : undefined;
    if (!field && !button) return;
    if (title && title !== lastTitle) lines.push(title);
    lastTitle = title;
    if (field && field.label !== field.name && field.label !== title) lines.push(field.label);
    if (node.typeName === 'Choice') {
      const options = blockProps.Choice.safeParse(node.props).data?.options ?? [];
      for (const option of options) lines.push(choiceOption.parse(option).label);
    }
    if (button) lines.push(button.label);
  });
  return lines.join('\n');
}

export function answeringFrame(root: BlockValue, extensions: ExtensionBlocks): string | null {
  let found: string | null = null;
  eachNode(root, (node) => {
    if (!found && extensions.get(node.typeName)?.answers) found = node.typeName;
  });
  return found;
}

function askingTitle(root: BlockValue): string | null {
  let title: string | null = null;
  let found = false;
  eachNode(root, (node, cardTitle) => {
    if (found) return;
    const field = fieldOf(node);
    if (!field && node.typeName !== 'Button') return;
    found = true;
    title = cardTitle.trim() || (field ? (field.label !== field.name ? field.label : field.name) : null);
  });
  return title;
}

const visibleProps = z.object({
  title: z.string().optional(),
  label: z.string().optional(),
  markdown: z.string().optional(),
  value: z.union([z.string(), z.number()]).optional(),
  columns: z.array(z.string()).optional(),
  items: z.array(z.object({
    title: z.string().optional(),
    label: z.string().optional(),
    value: z.union([z.string(), z.number()]).optional(),
  })).optional(),
});

function visibleText(root: BlockValue): string {
  const words: (string | number | undefined)[] = [];
  eachNode(root, (node) => {
    const shown = visibleProps.safeParse(node.props).data;
    if (!shown) return;
    words.push(shown.title, shown.label, shown.markdown, shown.value, ...shown.columns ?? []);
    for (const item of shown.items ?? []) words.push(item.title, item.label, item.value);
  });
  return words.filter((word) => word !== undefined && word !== '').join(' ');
}

export const blockSummary = (root: BlockValue): string => (
  askingTitle(root) ?? blockQuestions(root)[0] ?? visibleText(root)
);

export type BlockPath = string;
export const blockPath = (parent: BlockPath, index: number): BlockPath => (parent ? `${parent}/${index}` : String(index));

const isButtonRun = (value: BlockValue) => {
  const node = blockNode.safeParse(value);
  if (!node.success) return false;
  if (node.data.typeName === 'Button') return true;
  return node.data.typeName === 'Row'
    && (childSlots.safeParse(node.data.props).data?.children ?? []).some((child) => blockNode.safeParse(child).data?.typeName === 'Button');
};

export function noteSlot(root: BlockValue): { parent: BlockPath; index: number } | null {
  let found: { parent: BlockPath; index: number } | null = null;
  const walk = (value: BlockValue, path: BlockPath) => {
    const children = childSlots.safeParse(blockNode.safeParse(value).data?.props).data?.children;
    if (!children) return;
    children.forEach((child, index) => {
      if (isButtonRun(child)) {
        if (index === 0 || !isButtonRun(children[index - 1])) found = { parent: path, index };
        return;
      }
      walk(child, blockPath(path, index));
    });
  };
  walk(root, '');
  return found;
}

export function decisionTitles(root: BlockValue): ReadonlySet<string> {
  const counts = new Map<string, number>();
  eachNode(root, (node) => {
    const title = node.typeName === 'Card' ? blockProps.Card.safeParse(node.props).data?.title : undefined;
    if (title) counts.set(title, (counts.get(title) ?? 0) + 1);
  });
  return new Set([...counts].flatMap(([title, count]) => (count === 1 ? [title] : [])));
}

export const decisionOf = (titles: ReadonlySet<string>, cardTitle: string, buttonValue: string | undefined): string => (
  titles.has(cardTitle) ? cardTitle : buttonValue ?? ''
);

const decisionsIn = (root: BlockValue, titles: ReadonlySet<string>) => {
  const decisions: string[] = [];
  let fields = false;
  eachNode(root, (node, cardTitle) => {
    if (fieldOf(node)) fields = true;
    const button = node.typeName === 'Button' ? blockProps.Button.safeParse(node.props) : null;
    const decision = button?.success ? decisionOf(titles, cardTitle, button.data.value) : null;
    if (decision !== null && !decisions.includes(decision)) decisions.push(decision);
  });
  return { decisions, fields };
};

export function cardDecision(card: BlockValue, titles: ReadonlySet<string>): string | null {
  const { decisions, fields } = decisionsIn(card, titles);
  return !fields && decisions.length === 1 ? decisions[0] : null;
}

export const blockDecisions = (root: BlockValue): string[] => decisionsIn(root, decisionTitles(root)).decisions;

export function blockButtonCount(root: BlockValue): number {
  let count = 0;
  eachNode(root, (node) => { if (node.typeName === 'Button') count += 1; });
  return count;
}
