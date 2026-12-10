import { reseed } from "./determinism";
import { Unsupported } from "./errors";
import { describeError } from "./expect";
import { type Fn, isFunction, isObject, isString, propertyOf } from "./kinds";
import { mock } from "./mocks";
import { beginCase, endCase, serialize, UNSTABLE } from "./serialize";

export { Unsupported } from "./errors";
export { expect } from "./expect";
export { jest, mock, setSystemTime, spyOn, vi, type Mock } from "./mocks";
export { serialize, UNSTABLE } from "./serialize";

interface Hook {
  fn: Fn;
}

interface Case {
  name: string;
  fn: Fn | null;
  mode: "run" | "skip" | "todo";
  only: boolean;
  block: Block;
}

interface Block {
  name: string;
  parent: Block | null;
  beforeAll: Hook[];
  afterAll: Hook[];
  beforeEach: Hook[];
  afterEach: Hook[];
  items: Array<Case | Block>;
  skip: boolean;
  only: boolean;
}

export interface CaseRecord {
  name: string;
  status: "pass" | "fail" | "skip" | "todo";
  error?: string;
  values: string[];
}

const root: Block = { name: "", parent: null, beforeAll: [], afterAll: [], beforeEach: [], afterEach: [], items: [], skip: false, only: false };
let current: Block = root;
let anyOnly = false;

function readPath<T>(row: T, path: string) {
  let value: T | undefined = row;
  for (const part of path.split(".")) value = value === null || value === undefined ? undefined : propertyOf(value, part);
  return value;
}

function formatName(template: string, args: unknown[], index: number): string {
  let used = 0;
  let name = template.replace(/%[sdifjopP#%]/g, (token) => {
    if (token === "%%") return "%";
    if (token === "%#") return String(index);
    const value = args[used];
    used += 1;
    if (token === "%d" || token === "%i") return String(Math.trunc(Number(value)));
    if (token === "%f") return String(Number(value));
    if (token === "%s") return isString(value) ? value : serialize(value);
    return serialize(value);
  });
  const row = args[0];
  if (args.length === 1 && isObject(row)) {
    name = name.replace(/\$([A-Za-z_][\w.]*)/g, (match, path: string) => {
      const value = readPath(row, path);
      return value === undefined ? match : isString(value) ? value : serialize(value);
    });
  }
  return name;
}

function addCase(name: string, fn: Fn | null, mode: Case["mode"], only = false) {
  if (only) anyOnly = true;
  current.items.push({ name, fn, mode, only, block: current });
}

function addBlock(name: string, body: Fn, skip = false, only = false) {
  if (only) anyOnly = true;
  const block: Block = { name, parent: current, beforeAll: [], afterAll: [], beforeEach: [], afterEach: [], items: [], skip: skip || current.skip, only };
  current.items.push(block);
  const previous = current;
  current = block;
  try {
    const result = body();
    if (result && isFunction(result.then)) throw new Unsupported("async describe body");
  } finally {
    current = previous;
  }
}

type Declare = (name: string, fn: Fn) => void;
type Each = (table: unknown[]) => (template: string, fn: Fn) => void;

function eachOf(declare: Declare): Each {
  return (table) => (template, fn) => {
    table.forEach((row, index) => {
      const args = Array.isArray(row) ? row : [row];
      declare(formatName(template, args, index), (...rest: unknown[]) => fn(...args, ...rest));
    });
  };
}

type DeclareCase = (name: string, fn?: Fn, timeout?: number) => void;

interface DeclareCaseWithEach extends DeclareCase {
  each: Each;
}

interface TestFn extends DeclareCaseWithEach {
  skip: DeclareCaseWithEach;
  only: DeclareCaseWithEach;
  todo: DeclareCase;
  failing: () => never;
  if: (condition: boolean) => DeclareCase;
  skipIf: (condition: boolean) => DeclareCase;
  todoIf: (condition: boolean) => DeclareCase;
}

function makeTest(): TestFn {
  const skip = Object.assign((name: string, fn?: Fn) => addCase(name, fn ?? null, "skip"), { each: eachOf((name, fn) => addCase(name, fn, "skip")) });
  const only = Object.assign((name: string, fn?: Fn) => addCase(name, fn ?? null, "run", true), { each: eachOf((name, fn) => addCase(name, fn, "run", true)) });
  const todo = (name: string, fn?: Fn) => addCase(name, fn ?? null, "todo");
  const t: TestFn = Object.assign((name: string, fn?: Fn) => addCase(name, fn ?? null, fn ? "run" : "todo"), {
    skip,
    only,
    todo,
    failing: (): never => { throw new Unsupported("test.failing"); },
    if: (condition: boolean) => (condition ? t : t.skip),
    skipIf: (condition: boolean) => (condition ? t.skip : t),
    todoIf: (condition: boolean) => (condition ? t.todo : t),
    each: eachOf((name, fn) => addCase(name, fn, "run")),
  });
  return t;
}

export const test = makeTest();
export const it = test;

type DeclareBlock = (name: string, body: Fn) => void;

interface DescribeFn extends DeclareBlock {
  skip: DeclareBlock;
  only: DeclareBlock;
  todo: (name: string) => void;
  if: (condition: boolean) => DeclareBlock;
  skipIf: (condition: boolean) => DeclareBlock;
  each: Each;
}

export const describe: DescribeFn = Object.assign((name: string, body: Fn) => addBlock(name, body), {
  skip: (name: string, body: Fn) => addBlock(name, body, true),
  only: (name: string, body: Fn) => addBlock(name, body, false, true),
  todo: (name: string) => addBlock(name, () => {}, true),
  if: (condition: boolean) => (condition ? describe : describe.skip),
  skipIf: (condition: boolean) => (condition ? describe.skip : describe),
  each: eachOf((name, fn) => addBlock(name, fn)),
});

export const beforeAll = (fn: Fn) => { current.beforeAll.push({ fn }); };
export const afterAll = (fn: Fn) => { current.afterAll.push({ fn }); };
export const beforeEach = (fn: Fn) => { current.beforeEach.push({ fn }); };
export const afterEach = (fn: Fn) => { current.afterEach.push({ fn }); };

async function call(fn: Fn): Promise<void> {
  if (fn.length > 0) {
    await new Promise<void>((resolve, reject) => {
      const done = <E>(error?: E) => (error ? reject(error) : resolve());
      const result = fn(done);
      if (result && isFunction(result.then)) result.then(() => resolve(), reject);
    });
    return;
  }
  await fn();
}

function fullName(block: Block, name: string): string {
  const parts: string[] = [name];
  for (let b: Block | null = block; b && b.parent; b = b.parent) parts.unshift(b.name);
  return parts.join(" > ");
}

function hasOnly(block: Block): boolean {
  return block.only || block.items.some((item) => ("items" in item ? hasOnly(item) : item.only));
}

function chain(block: Block): Block[] {
  const blocks: Block[] = [];
  for (let b: Block | null = block; b; b = b.parent) blocks.unshift(b);
  return blocks;
}

async function runBlock(block: Block, out: CaseRecord[], inOnly: boolean): Promise<void> {
  const active = (item: Case | Block): boolean => {
    if (!anyOnly || inOnly) return true;
    return "items" in item ? hasOnly(item) : item.only;
  };
  const runnable = block.items.some((item) => active(item) && !("items" in item ? item.skip : item.mode !== "run" || block.skip));
  let setupError: unknown;
  if (runnable) {
    for (const hook of block.beforeAll) {
      try { await call(hook.fn); } catch (error) { setupError = error; break; }
    }
  }
  for (const item of block.items) {
    if (!active(item)) continue;
    if ("items" in item) {
      await runBlock(item, out, inOnly || item.only);
      continue;
    }
    const name = fullName(block, item.name);
    if (item.mode !== "run" || block.skip) {
      out.push({ name, status: item.mode === "todo" ? "todo" : "skip", values: [] });
      continue;
    }
    const values = beginCase();
    reseed(name);
    let error: unknown = setupError;
    const blocks = chain(block);
    if (!error) {
      try {
        for (const b of blocks) for (const hook of b.beforeEach) await call(hook.fn);
        await call(item.fn!);
      } catch (caught) {
        error = caught;
      }
    }
    for (const b of [...blocks].reverse()) {
      for (const hook of b.afterEach) {
        try { await call(hook.fn); } catch (caught) { error ??= caught; }
      }
    }
    out.push(error ? { name, status: "fail", error: describeError(error), values } : { name, status: "pass", values });
    endCase();
  }
  if (runnable) {
    for (const hook of block.afterAll) {
      try { await call(hook.fn); } catch {}
    }
  }
}

export interface Mismatch {
  name: string;
  reason: string;
  expected?: string;
  actual?: string;
}

export interface Comparison {
  compared: number;
  matched: number;
  mismatches: Mismatch[];
}

export function compareRecords(expected: CaseRecord[], actual: CaseRecord[]): Comparison {
  const byName = new Map<string, CaseRecord[]>();
  for (const record of actual) byName.set(record.name, [...(byName.get(record.name) ?? []), record]);
  const result: Comparison = { compared: 0, matched: 0, mismatches: [] };
  for (const want of expected) {
    if (want.status !== "pass") continue;
    result.compared += 1;
    const got = byName.get(want.name)?.shift();
    if (!got) {
      result.mismatches.push({ name: want.name, reason: "missing" });
      continue;
    }
    if (got.status !== "pass") {
      result.mismatches.push({ name: want.name, reason: `failed: ${got.error ?? got.status}` });
      continue;
    }
    const index = want.values.findIndex((value, i) => value !== UNSTABLE && value !== got.values[i]);
    if (index === -1 && want.values.length === got.values.length) {
      result.matched += 1;
      continue;
    }
    const at = index === -1 ? Math.min(want.values.length, got.values.length) : index;
    result.mismatches.push({
      name: want.name,
      reason: `value ${at + 1} of ${want.values.length} differs`,
      expected: want.values[at]?.slice(0, 400),
      actual: got.values[at]?.slice(0, 400),
    });
  }
  const declared = new Set(expected.map((want) => want.name));
  for (const got of actual) {
    if (!declared.has(got.name)) result.mismatches.push({ name: got.name, reason: `declared only in this runtime (${got.status})` });
  }
  return result;
}

export async function run(): Promise<CaseRecord[]> {
  const out: CaseRecord[] = [];
  await runBlock(root, out, false);
  mock.restore();
  return out;
}
