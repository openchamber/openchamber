import type { Json } from '../model.ts';
import { clone, getAt, lastSegment, plainObject, setAt, walk } from './manifest-json.ts';
import type { Segment } from './manifest-json.ts';

type SchemaResult = { success: true; data: Json } | { success: false };
type Schema = { safeParse(value: Json): SchemaResult };

export function buildIcons(guestIconPackSchema: Schema, guestIconPacksSchema: Schema): string[] {
  const iconOut: string[] = [];
  const iconSeen = new Set<string>();
  const iconDocs: Json[] = [
    { id: 'pack-one', name: 'Pack One', tint: true, icons: { home: 'icons/home.png' }, details: { home: 'Home icon' } },
    { id: 'pack-two', name: 'Pack Two', icons: { logo: 'icons/logo.PNG', deep: 'a/b/c/d/e/f/g/h/i/j/k/l/m/n/o/p/file.png' } },
    { id: 'pack.json', name: 'Name with dot', icons: { a: 'x.png' } },
    { id: 'K1._-', name: '  Trimmed  ', icons: { 'a._-': 'icons/a.png' } },
  ];
  function addIconDirect(value: Json) {
    const text = JSON.stringify(value);
    if (iconSeen.has(text)) return;
    iconSeen.add(text);
    const r = guestIconPackSchema.safeParse(value);
    iconOut.push(JSON.stringify({ text, want: r.success ? { ok: true, value: r.data } : { ok: false } }));
  }
  function addIconsList(list: Json) {
    const text = JSON.stringify(list);
    if (iconSeen.has(`list:${text}`)) return;
    iconSeen.add(`list:${text}`);
    const r = guestIconPacksSchema.safeParse(list);
    iconOut.push(JSON.stringify({ text: text, list: true, want: r.success ? { ok: true, value: r.data } : { ok: false } }));
  }
  const iconMutPaths: Segment[][] = [];
  for (const v of iconDocs) {
    addIconDirect(v);
    iconMutPaths.length = 0;
    walk(v, [], iconMutPaths);
    for (const p of iconMutPaths) {
      if (p.length === 0) continue;
      const cur = getAt(v, p);
      const m = clone(v);
      const parent = getAt(m, p.slice(0, -1));
      const last = lastSegment(p);
      for (const repl of [null, 123, '', '  x  ', 'a'.repeat(129), 'a'.repeat(500), '.hidden.png', 'x.jpg', 'x.PNG']) {
        setAt(parent, last, repl);
        addIconDirect(m);
      }
      if (typeof cur === 'string') {
        for (const n of [1, 128, 129, 500, 501]) {
          setAt(parent, last, 'a'.repeat(n));
          addIconDirect(m);
        }
      }
      if (typeof cur === 'number') {
        for (const repl of [-1, 0, 1, 1.5, 23, 24, 25]) {
          setAt(parent, last, repl);
          addIconDirect(m);
        }
      }
      if (typeof cur === 'boolean') {
        setAt(parent, last, !cur);
        addIconDirect(m);
      }
      if (cur && typeof cur === 'object' && !Array.isArray(cur)) {
        setAt(parent, last, {});
        addIconDirect(m);
        const withExtra = clone(v);
        const ep = getAt(withExtra, p);
        if (!plainObject(ep)) throw new Error('icon path parent is not an object');
        ep.__extra__ = true;
        addIconDirect(withExtra);
      }
      if (Array.isArray(cur)) {
        setAt(parent, last, []);
        addIconDirect(m);
        setAt(parent, last, [...clone(cur), ...clone(cur)]);
        addIconDirect(m);
      }
      const withNull = clone(v);
      setAt(getAt(withNull, p.slice(0, -1)), last, null);
      addIconDirect(withNull);
    }
  }
  for (const extra of [
    null, {}, [], 'x', 1, true,
    { id: 'a', name: 'A', icons: {} },
    { id: 'a', name: 'A', icons: { x: 'a.png' }, details: { y: 'missing' } },
    { id: 'a', name: 'A', icons: { x: 'a.png' }, details: { x: 'ok' } },
    { id: 'a', name: 'A', icons: { x: 'a.png' }, __proto__: 1 },
    JSON.parse('{"id":"a","name":"A","icons":{"__proto__":"a.png"}}'),
    { id: 'a', name: 'A', icons: { x: 'a.png' }, tint: 'yes' },
    { id: 'a', name: 'A', icons: { x: 'a.png' }, tint: false },
  ]) addIconDirect(extra);
  for (const list of [
    [iconDocs[0], iconDocs[0]],
    [iconDocs[0], iconDocs[1]],
    [],
    [iconDocs[0], iconDocs[1], iconDocs[2], iconDocs[3]],
    [iconDocs[0], iconDocs[0], iconDocs[0], iconDocs[0], iconDocs[0], iconDocs[0], iconDocs[0], iconDocs[0], iconDocs[0]],
    [{ id: 'a', name: 'A', icons: { x: 'a.png' } }, null],
    'x', null, {},
  ]) addIconsList(list);
  return iconOut;
}
