const missing = new Set<string>();

export function lacks(what: string): void {
  if (missing.has(what)) return;
  missing.add(what);
  Reflect.set(globalThis, "__pageLacks", missing);
}
