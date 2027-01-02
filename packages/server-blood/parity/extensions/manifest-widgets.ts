import type { Json } from '../model.ts';
import { clone, getAt, lastSegment, setAt, walk } from './manifest-json.ts';
import type { Segment } from './manifest-json.ts';

type SchemaResult = { success: true; data: Json } | { success: false };
type Schema = { safeParse(value: Json): SchemaResult };

export function buildWidgets(guestInlineWidgetSchema: Schema): string[] {
  const widgetOut: string[] = [];
  const widgetSeen = new Set<string>();
  const widgets: Json[] = [
    { tone: 'neutral', parts: [{ icon: 'search' }, { text: 'Hello', tone: 'info', mono: false }, { badge: 'Badge', tone: 'warning' }, { button: { icon: 'link', label: 'Open', title: 'Open it', action: { url: 'https://example.com/x' } } }, { progress: { value: 0, max: 1 } }], action: { service: { path: '/widget', body: { a: 1, b: [true, null, 'x'] } } } },
    { parts: [{ icon: 'pack:pack_name:icon-id' }], action: { block: { name: 'DeskChart', args: { url: 'x' } } } },
    { parts: [{ icon: 'IB' }], action: { block: { name: 'DeskChart' } } },
    { parts: [{ button: { label: 'L', title: 'T', action: { url: 'http://example.com/a' } } }] },
    { parts: [{ button: { title: 'T', action: { url: 'https://example.com/{url}' } } }] },
    { parts: [{ text: 'x' }] },
    { tone: 'default', parts: [{ text: 'x' }] },
  ];
  function addWidgetDirect(value: Json) {
    const text = JSON.stringify(value);
    if (widgetSeen.has(text)) return;
    widgetSeen.add(text);
    const r = guestInlineWidgetSchema.safeParse(value);
    widgetOut.push(JSON.stringify({ text, want: r.success ? { ok: true, value: r.data } : { ok: false } }));
  }
  for (const w of widgets) {
    addWidgetDirect(w);
    const paths: Segment[][] = [];
    walk(w, [], paths);
    for (const p of paths) {
      if (p.length === 0) continue;
      const cur = getAt(w, p);
      const last = lastSegment(p);
      for (const repl of [null, 123, '', '  x  ', true, [], {}, 'https://user:pass@example.com/a', 'ftp://example.com/a', 'https://example.com/a', '/x', 'a'.repeat(129), 'a'.repeat(2049)]) {
        const m = clone(w);
        setAt(getAt(m, p.slice(0, -1)), last, repl);
        addWidgetDirect(m);
      }
      if (typeof cur === 'number') {
        for (const repl of [-1, 0, 1, 1.5, 2, 3]) {
          const m = clone(w);
          setAt(getAt(m, p.slice(0, -1)), last, repl);
          addWidgetDirect(m);
        }
      }
      if (typeof cur === 'string') {
        for (const n of [0, 1, 120, 121, 40, 41, 2048, 2049]) {
          const m = clone(w);
          setAt(getAt(m, p.slice(0, -1)), last, 'a'.repeat(n));
          addWidgetDirect(m);
        }
      }
      if (Array.isArray(cur)) {
        const m = clone(w);
        setAt(getAt(m, p.slice(0, -1)), last, []);
        addWidgetDirect(m);
        const m2 = clone(w);
        const arr = getAt(m2, p);
        if (!Array.isArray(arr)) throw new Error('widget path is not an array');
        arr.push(...clone(arr));
        addWidgetDirect(m2);
      }
      if (cur && typeof cur === 'object' && !Array.isArray(cur)) {
        const m = clone(w);
        setAt(getAt(m, p), '__extra__', true);
        addWidgetDirect(m);
      }
    }
  }
  for (const x of [null, {}, [], 'x', 1, true, { parts: [] }, { parts: [{ text: 'x' }], __extra__: 1 }]) addWidgetDirect(x);
  return widgetOut;
}
