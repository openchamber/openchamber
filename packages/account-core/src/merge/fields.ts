import type { JsonObject, JsonValue } from '../json.ts';

export type FieldSide = { value: JsonObject; t: number; device: string };

export type MergeFieldsInput = {
  base: JsonObject | null;
  local: FieldSide;
  remote: FieldSide;
  sets?: readonly string[];
};

export type MergeFieldsResult = { merged: JsonObject; contested: string[] };

const canonical = (value: JsonValue | undefined): string => {
  if (value === undefined) return 'undefined';
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && Object.prototype.toString.call(value) === '[object Object]') {
    const entries = Object.entries(value).sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
    return `{${entries.map(([key, child]) => `${JSON.stringify(key)}:${canonical(child)}`).join(',')}}`;
  }
  return JSON.stringify(value);
};

export const jsonEqual = (left: JsonValue | undefined, right: JsonValue | undefined): boolean => canonical(left) === canonical(right);

const asArray = (value: JsonValue | undefined): JsonValue[] | null => (Array.isArray(value) ? value : value === undefined ? [] : null);

const mergeSet = (base: JsonValue | undefined, local: JsonValue | undefined, remote: JsonValue | undefined): JsonValue[] | null => {
  const baseItems = asArray(base);
  const localItems = asArray(local);
  const remoteItems = asArray(remote);
  if (!baseItems || !localItems || !remoteItems) return null;
  const baseKeys = new Set(baseItems.map(canonical));
  const localKeys = new Set(localItems.map(canonical));
  const remoteKeys = new Set(remoteItems.map(canonical));
  const removed = new Set([...baseKeys].filter((key) => !localKeys.has(key) || !remoteKeys.has(key)));
  const out: JsonValue[] = [];
  const seen = new Set<string>();
  for (const item of [...localItems, ...remoteItems]) {
    const key = canonical(item);
    if (removed.has(key) || seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
};

const laterWins = (local: FieldSide, remote: FieldSide): 'local' | 'remote' => {
  if (local.t !== remote.t) return local.t > remote.t ? 'local' : 'remote';
  return local.device >= remote.device ? 'local' : 'remote';
};

export const mergeFields = (input: MergeFieldsInput): MergeFieldsResult => {
  const base = input.base ?? {};
  const local = input.local.value;
  const remote = input.remote.value;
  const sets = new Set(input.sets ?? []);
  const merged: JsonObject = Object.create(null);
  const contested: string[] = [];
  const keys = [...new Set([...Object.keys(local), ...Object.keys(remote), ...Object.keys(base)])];
  for (const key of keys) {
    const baseValue = Object.hasOwn(base, key) ? base[key] : undefined;
    const localValue = Object.hasOwn(local, key) ? local[key] : undefined;
    const remoteValue = Object.hasOwn(remote, key) ? remote[key] : undefined;
    let value: JsonValue | undefined;
    if (jsonEqual(localValue, remoteValue) || jsonEqual(remoteValue, baseValue)) {
      value = localValue;
    } else if (jsonEqual(localValue, baseValue)) {
      value = remoteValue;
    } else {
      const setMerge = sets.has(key) ? mergeSet(baseValue, localValue, remoteValue) : null;
      if (setMerge) {
        value = setMerge;
      } else {
        contested.push(key);
        value = laterWins(input.local, input.remote) === 'local' ? localValue : remoteValue;
      }
    }
    if (value !== undefined) Object.defineProperty(merged, key, { value, enumerable: true, writable: true, configurable: true });
  }
  return { merged, contested };
};
