const KEYWORDS_CHROMIUM_SKIPS = new Set(["ui-monospace", "ui-sans-serif", "ui-serif", "ui-rounded"]);

function familiesQuotesKept(value) {
  const families = [];
  let current = "";
  let quote = null;
  for (const ch of value) {
    if (quote) {
      if (ch === quote) quote = null;
      current += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
    } else if (ch === ",") {
      families.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  families.push(current.trim());
  return families.filter(Boolean);
}

export function chromiumFontStack(value) {
  return familiesQuotesKept(value).filter((family) => !KEYWORDS_CHROMIUM_SKIPS.has(family)).join(", ");
}

export function withChromiumFontStacks(tokens) {
  const out = { ...tokens };
  for (const name of ["font-sans", "font-mono"]) {
    const stack = out[name];
    if (stack !== undefined) out[name] = chromiumFontStack(String(stack));
  }
  return out;
}
