import type { Json } from './model.ts';

export const universal: Json[] = [true, false, null, 0, 1, '', 'x', [], {}, -1, 1.5, '1', 'true', ' ', '  x  ', ['x'], { a: 1 }, 3.9999, 100000, 1e21, 9007199254740992, -0.5,
  ['x', 'x', ' x ', '', 1, null, true, ['y']], { a: 'x', ' b ': ' y ', '': 'z', c: null, d: ['x'] }, [[]], [{}], 'x'.repeat(65), 'x'.repeat(600), 'Ünï😀\u0000\n', '\ud83d',
  'a/b', '/p/project', '/p/project/', '~/x', '#ABCDEF', 'https://user:pass@example.invalid/x', { constructor: 'x', toString: 1 }];

const lower = (value: Json): Json[] => {
  if (typeof value === 'string') return [` ${value} `, value.toUpperCase(), `${value}x`];
  if (typeof value === 'number') return [value - 1, value + 1, value + 0.5, String(value)];
  if (typeof value === 'boolean') return [!value, String(value)];
  if (Array.isArray(value)) return value.length === 0 ? [] : [[...value, ...value], [null, ...value, 7], value.slice(1), ...lower(value[0] as Json).slice(0, 3).map((v) => [v])];
  if (value === null) return [];
  const out: Json[] = [{ ...value, unknownKey: 1 }];
  for (const key of Object.keys(value).slice(0, 12)) {
    const { [key]: dropped, ...left } = value;
    out.push(left, { ...value, [key]: null }, ...lower(dropped as Json).slice(0, 3).map((v) => ({ ...value, [key]: v })));
  }
  return out;
};
const unique = (list: Json[]) => [...new Map(list.map((v) => [JSON.stringify(v), v])).values()];
// Short values first, so a smaller index is a simpler request.
export const candidates = (known: Json[]) => {
  const near = unique([...known, ...known.flatMap(lower)]).sort((a, b) => JSON.stringify(a).length - JSON.stringify(b).length).slice(0, 160);
  return unique([...universal.slice(0, 9), ...near, ...universal.slice(9)]);
};

type Schema = { type?: string; properties?: Record<string, Schema>; items?: Schema; enum?: Json[]; const?: Json; anyOf?: Schema[]; oneOf?: Schema[]; required?: string[];
  minimum?: number; maximum?: number; minLength?: number; maxLength?: number; additionalProperties?: Schema | boolean };
// Values a zod schema of the old server accepts, and values just outside it.
export function fromSchema(schema: Schema, depth = 0): { good: Json[]; bad: Json[] } {
  const parts = schema.anyOf ?? schema.oneOf;
  if (parts) { const all = parts.map((s) => fromSchema(s, depth + 1)); return { good: all.flatMap((v) => v.good), bad: all.flatMap((v) => v.bad) }; }
  if (schema.const !== undefined) return { good: [schema.const], bad: ['x', null] };
  if (schema.enum) return { good: schema.enum, bad: ['x', '', null, ` ${String(schema.enum[0])}`] };
  switch (schema.type) {
    case 'boolean': return { good: [true, false], bad: ['true', 1, null] };
    case 'null': return { good: [null], bad: [] };
    case 'number': case 'integer': {
      const low = Math.max(schema.minimum ?? 0, -1e9);
      const high = Math.min(schema.maximum ?? 100, 1e9);
      return { good: [low, high, Math.floor((low + high) / 2)], bad: [low - 1, high + 1, low + 0.5, '1', null] };
    }
    case 'string': {
      const min = schema.minLength ?? 0;
      return { good: ['x'.repeat(Math.max(1, min)), ' a ', 'Ünï😀', ...(min === 0 ? [''] : []), ...(schema.maxLength ? ['x'.repeat(schema.maxLength)] : ['x'.repeat(300)])],
        bad: [1, null, ...(min > 0 ? [''] : []), ...(schema.maxLength ? ['x'.repeat(schema.maxLength + 1)] : [])] };
    }
    case 'array': {
      const item = fromSchema(schema.items ?? {}, depth + 1);
      const first = item.good[0] ?? 'x';
      return { good: [[], [first], item.good.slice(0, 4), [first, first]], bad: ['x', null, ...item.bad.slice(0, 4).map((v) => [v])] };
    }
    case 'object': {
      const fields = Object.entries(schema.properties ?? {}).map(([key, s]) => [key, fromSchema(s, depth + 1)] as const);
      const required = new Set(schema.required ?? []);
      const least = Object.fromEntries(fields.filter(([key]) => required.has(key)).map(([key, v]) => [key, v.good[0] ?? null]));
      const good: Json[] = [least];
      const bad: Json[] = [{ ...least, unknownKey: 1 }];
      for (const [key, v] of fields) {
        for (const value of v.good) good.push({ ...least, [key]: value });
        for (const value of v.bad) bad.push({ ...least, [key]: value });
        if (required.has(key)) { const { [key]: _dropped, ...left } = least; bad.push(left); }
      }
      if (typeof schema.additionalProperties === 'object') for (const v of fromSchema(schema.additionalProperties, depth + 1).good) good.push({ ...least, a: v });
      return { good: unique(good), bad: unique(bad) };
    }
    default: return { good: ['x', 1, null], bad: [] };
  }
}
export const bodiesOf = (schemas: Schema[]) => {
  const all = schemas.map((s) => fromSchema(s));
  return unique([...all.flatMap((v) => v.good), ...all.flatMap((v) => v.bad), [], {}]);
};
