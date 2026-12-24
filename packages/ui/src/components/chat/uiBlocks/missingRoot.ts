import { parseExpression, split, tokenize, walkAST, type ASTNode } from '@openuidev/lang-core';

type Token = ReturnType<typeof tokenize>[number];

const FENCE = /[ \t]*```/y;

// external: https://github.com/thesysdev/openui/tree/main/packages/lang-core Token kinds are not exported; derive them with the tokenizer.
const tokenKind = (text: string) => tokenize(text)[0].t;
const NEWLINE = tokenKind('\n');
const EOF = tokenKind('');
const LIST_OPEN = tokenKind('[');
const LIST_CLOSE = tokenKind(']');
const CLOSER_OF = new Map([[tokenKind('('), tokenKind(')')], [LIST_OPEN, LIST_CLOSE], [tokenKind('{'), tokenKind('}')]]);
const CLOSERS = new Set(CLOSER_OF.values());

const isStack = (node: ASTNode): boolean => node.k === 'Comp' && node.name === 'Stack';

const opensFence = (code: string, at: number): boolean => {
  FENCE.lastIndex = at;
  return FENCE.test(code);
};

function expressionsIn(tokens: Token[]): ASTNode[] | null {
  const open: Token['t'][] = [];
  for (const { t } of tokens) {
    const closer = CLOSER_OF.get(t);
    if (closer !== undefined) open.push(closer);
    else if (CLOSERS.has(t) && open.pop() !== t) return null;
  }
  if (open.length) return null;
  const body = tokens.filter(({ t }) => t !== NEWLINE && t !== EOF);
  // external: https://github.com/thesysdev/openui/tree/main/packages/lang-core List parsing reads every value, including values separated only by whitespace.
  const list = parseExpression([{ t: LIST_OPEN }, ...body, { t: LIST_CLOSE }]);
  return list.k === 'Arr' ? list.els : null;
}

function entryOf(definitions: Map<string, ASTNode>): string | null {
  const used = new Set<string>();
  for (const value of definitions.values()) {
    walkAST(value, (node) => {
      if (node.k === 'Ref') used.add(node.n);
    });
  }
  const entries = [...definitions].filter(([name]) => !used.has(name));
  if (entries.length !== 1) return null;
  const [[name, value]] = entries;
  return isStack(value) ? name : `Stack([${name}])`;
}

export function addMissingRoot(code: string): string | null {
  const tokens = tokenize(code);
  if (opensFence(code, 0) || tokens.some((token) => token.t === NEWLINE && token.start !== undefined && opensFence(code, token.start + 1))) return null;
  const definitions = new Map<string, ASTNode>();
  const statements: string[] = [];
  const gaps: string[] = [];
  let after = 0;
  for (const { id, tokens: statementTokens, start, end } of split(tokens)) {
    if (id === 'root' || definitions.has(id)) return null;
    const values = expressionsIn(statementTokens);
    if (values?.length !== 1) return null;
    definitions.set(id, values[0]);
    statements.push(code.slice(start, end));
    gaps.push(code.slice(after, start));
    after = end ?? code.length;
  }
  gaps.push(code.slice(after));
  const calls: ASTNode[] = [];
  for (const gap of gaps) {
    const found = expressionsIn(tokenize(gap));
    if (!found?.every((call) => call.k === 'Comp')) return null;
    calls.push(...found);
  }
  const rest = gaps.join('\n').trim();
  const root = !calls.length ? entryOf(definitions)
    : calls.length === 1 && isStack(calls[0]) ? rest
      : `Stack([\n${rest}\n])`;
  return root && [`root = ${root}`, ...statements].join('\n');
}
