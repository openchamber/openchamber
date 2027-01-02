import type { Json } from '../model.ts';

export type Segment = string | number;

type JsonObject = { [key: string]: Json };

export type Mut =
  | { op: 'set'; path: Segment[]; value: Json }
  | { op: 'remove'; path: Segment[] }
  | { op: 'dup'; path: Segment[] };

export type DiffOp =
  | { op: 'remove'; path: Segment[] }
  | { op: 'set'; path: Segment[]; value: Json };

export const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

export function plainObject(v: Json): v is JsonObject {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

export function lastSegment(path: Segment[]): Segment {
  if (path.length === 0) throw new Error('mutation path is empty');
  const last = path[path.length - 1];
  if (last === undefined) throw new Error('mutation path is empty');
  return last;
}

function readChild(value: Json, key: Segment): Json {
  if (Array.isArray(value)) {
    if (typeof key !== 'number') throw new Error('array index must be a number');
    const child = value[key];
    if (child === undefined) throw new Error('missing array index');
    return child;
  }
  if (value !== null && typeof value === 'object') {
    const child = value[String(key)];
    if (child === undefined) throw new Error('missing object key');
    return child;
  }
  throw new Error('path traverses a scalar');
}

export function getAt(root: Json, path: Segment[]): Json {
  let cur = root;
  for (const key of path) cur = readChild(cur, key);
  return cur;
}

export function setAt(container: Json, key: Segment, value: Json): void {
  if (Array.isArray(container)) {
    if (typeof key !== 'number') throw new Error('array index must be a number');
    container[key] = value;
    return;
  }
  if (container !== null && typeof container === 'object') {
    container[String(key)] = value;
    return;
  }
  throw new Error('mutation parent is not a container');
}

export function deleteAt(container: Json, key: Segment): void {
  if (Array.isArray(container)) {
    if (typeof key !== 'number') throw new Error('array index must be a number');
    delete container[key];
    return;
  }
  if (container !== null && typeof container === 'object') {
    delete container[String(key)];
    return;
  }
  throw new Error('mutation parent is not a container');
}

export function applyMut(base: Json, mut: Mut): Json {
  const root = clone(base);
  if (mut.op === 'dup') {
    const arr = getAt(root, mut.path);
    if (!Array.isArray(arr)) throw new Error('dup path is not an array');
    arr.push(clone(arr[0]));
    return root;
  }
  if (mut.op === 'remove') {
    const parent = getAt(root, mut.path.slice(0, -1));
    deleteAt(parent, lastSegment(mut.path));
    return root;
  }
  const parent = getAt(root, mut.path.slice(0, -1));
  setAt(parent, lastSegment(mut.path), clone(mut.value));
  return root;
}

export function walk(value: Json, path: Segment[], out: Segment[][]): void {
  out.push(path);
  if (Array.isArray(value)) {
    value.forEach((item, i) => walk(item, [...path, i], out));
  } else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) walk(v, [...path, k], out);
  }
}

export function normPath(path: Segment[]): string {
  return path.map((p) => (typeof p === 'number' ? '*' : p)).join('.');
}

export function sameValue(a: Json, b: Json): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) if (!sameValue(a[i], b[i])) return false;
    return true;
  }
  if (plainObject(a) && plainObject(b)) {
    const ak = Object.keys(a);
    const bk = Object.keys(b);
    if (ak.length !== bk.length) return false;
    for (let i = 0; i < ak.length; i += 1) {
      if (ak[i] !== bk[i]) return false;
      if (!sameValue(a[ak[i]], b[bk[i]])) return false;
    }
    return true;
  }
  return false;
}

export function diffWants(a: Json, b: Json | undefined, at: Segment[], ops: DiffOp[]): void {
  if (b === undefined) {
    ops.push({ op: 'remove', path: at });
    return;
  }
  if (sameValue(a, b)) return;
  if (!plainObject(a) || !plainObject(b)) {
    ops.push({ op: 'set', path: at, value: b });
    return;
  }
  const ak = Object.keys(a);
  const bk = Object.keys(b);
  const kept = ak.filter((k) => Object.prototype.hasOwnProperty.call(b, k));
  if (bk.length < kept.length || kept.some((k, i) => bk[i] !== k)) {
    ops.push({ op: 'set', path: at, value: b });
    return;
  }
  for (const k of ak) {
    if (!Object.prototype.hasOwnProperty.call(b, k)) ops.push({ op: 'remove', path: [...at, k] });
  }
  for (const k of kept) diffWants(a[k], b[k], [...at, k], ops);
  for (let i = kept.length; i < bk.length; i += 1) ops.push({ op: 'set', path: [...at, bk[i]], value: b[bk[i]] });
}

export function mutationKey(m: Mut): string {
  return JSON.stringify(m);
}
