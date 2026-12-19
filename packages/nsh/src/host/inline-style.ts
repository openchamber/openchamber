const DECLARATION = /(?:[^;"'(]|"[^"]*"|'[^']*'|\([^)]*\))+/g;

export function inlineStyle(source: string) {
  const declared = new Map<string, string>();
  for (const [declaration] of source.matchAll(DECLARATION)) {
    const colon = declaration.indexOf(":");
    if (colon < 1) continue;
    const value = declaration.slice(colon + 1).replace(/!\s*important\s*$/i, "").trim();
    if (value) declared.set(declaration.slice(0, colon).trim().toLowerCase(), /^[a-z-]+$/i.test(value) ? value.toLowerCase() : value);
  }
  return new Proxy(Object.fromEntries(declared), {
    get: (_target, property) => declared.get(String(property).replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)) ?? "",
    set: () => false,
  });
}
