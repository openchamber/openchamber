import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
const COLOR_PREFIXES = ["bg", "text", "border", "border-t", "border-r", "border-b", "border-l", "border-x", "border-y", "border-s", "border-e", "ring", "ring-offset", "outline", "fill", "stroke", "from", "via", "to", "decoration", "placeholder", "caret", "accent", "shadow", "inset-shadow", "inset-ring"];
const TAILWIND_LIKE = /^(typography-|dark$|group$|active$|before$|after$|flex|grid|block$|hidden$|truncate$|overflow-|h-|w-|min-|max-|bg-|text-|font-|leading-|whitespace-|animate-|p[xytrbl]?-|m[xytrbl]?-|gap-|rounded|border|shadow|opacity-|items-|justify-|self-|inset|top-|left-|right-|bottom-|z-|size-)/;
const UNKNOWN = [
  [/^peer-/, "peer-* variants have no NSH counterpart"],
  [/^(before|after):/, "pseudo-elements have no NSH counterpart"],
  [/^\[[^\]]*:[^\]]*\]$/, "arbitrary properties have no NSH counterpart"],
  [/^\[&/, "arbitrary selector variants have no NSH counterpart"],
  [/^overflow(-[xy])?-(auto|scroll)$/, "a scrolling box is a Scroll element in NSH"],
  [/^divide-/, "divide-* is unknown to NSH"],
  [/^columns-/, "columns-* is unknown to NSH"],
  [/^float-/, "float-* is unknown to NSH"],
  [/^container$/, "container is unknown to NSH"],
  [/^@/, "container queries are unknown to NSH"],
  [/^order-/, "order-* is unknown to NSH"],
  [/^transform-3d$/, "transform-3d is unknown to NSH"],
  [/^select-all$/, "select-all is unknown to NSH"],
  [/^(border|outline)-double$/, "double borders are unknown to NSH"],
  [/^(min|max)-[wh]-(min|max|fit)$/, "intrinsic min/max sizes are unknown to NSH"],
  [/^snap-/, "snap-* is unknown to NSH"],
  [/^scroll-/, "scroll-* is unknown to NSH"],
  [/^overscroll-/, "overscroll-* is unknown to NSH"],
  [/^touch-/, "touch-* is unknown to NSH"],
  [/^isolate$/, "isolate is unknown to NSH"],
  [/^(not-)?sr-only$/, "screen-reader-only text is an accessibilityLabel in NSH"]
];
const WEIGHTS = new Map([["400", "font-normal"], ["500", "font-medium"], ["600", "font-semibold"], ["700", "font-bold"]]);
function cssRules(css) {
  const rules = [];
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const match of clean.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const declarations = new Map;
    for (const declaration of match[2].split(";")) {
      const at = declaration.indexOf(":");
      if (at > 0)
        declarations.set(declaration.slice(0, at).trim(), declaration.slice(at + 1).trim().replace(/\s*!important$/, ""));
    }
    rules.push([match[1].trim(), declarations]);
  }
  return rules;
}
const remPx = (value) => {
  const rem = /^(-?[\d.]+)rem$/.exec(value);
  if (rem)
    return Number(rem[1]) * 16;
  const px = /^(-?[\d.]+)px$/.exec(value);
  return px ? Number(px[1]) : null;
};

export class ClassTranslator {
  tokens;
  typography = new Map;
  constructor(packageDir) {
    const theme = JSON.parse(readFileSync(path.join(packageDir, "theme/themes/openchamber.theme.json"), "utf8"));
    this.tokens = new Set(Object.keys(theme.cssVars.light));
    const styles = path.join(packageDir, "../ui/src/styles");
    const variables = new Map;
    for (const [selector, declarations] of cssRules(readFileSync(path.join(styles, "design-system.css"), "utf8"))) {
      if (!/(^|,)\s*:root\s*($|,)/.test(selector))
        continue;
      for (const [name, value] of declarations)
        if (name.startsWith("--") && !variables.has(name))
          variables.set(name, value);
    }
    const resolve = (value) => value.replace(/var\((--[\w-]+)(?:,\s*([^)]+))?\)/g, (_, name, fallback) => variables.get(name) ?? fallback ?? `var(${name})`);
    const sheets = readdirSync(styles).filter((name) => name.endsWith(".css")).map((name) => readFileSync(path.join(styles, name), "utf8"));
    this.stylesheetClasses = new Set();
    for (const sheet of [...sheets, readFileSync(path.join(packageDir, "../ui/src/index.css"), "utf8")]) {
      for (const [selector] of cssRules(sheet)) {
        for (const part of selector.split(",")) {
          const subject = /^\s*\.(-?[a-zA-Z_][\w-]*)/.exec(part);
          if (subject && !TAILWIND_LIKE.test(subject[1])) this.stylesheetClasses.add(subject[1]);
          for (const match of part.matchAll(/\.(oc-[\w-]+)/g)) this.stylesheetClasses.add(match[1]);
        }
      }
      for (const match of sheet.matchAll(/@utility\s+([\w-]+)/g)) this.stylesheetClasses.add(match[1]);
    }
    for (const [selector, declarations] of sheets.flatMap((sheet) => cssRules(sheet))) {
      const size = declarations.get("font-size");
      if (!size)
        continue;
      const fontSize = remPx(resolve(size));
      if (fontSize === null)
        continue;
      const entry = { fontSize };
      const lineHeight = declarations.get("line-height");
      const round = lineHeight && /^round\(([\d.]+)em,\s*1px\)$/.exec(lineHeight);
      if (round)
        entry.lineHeight = `leading-[${Math.round(fontSize * Number(round[1]))}px]`;
      else if (lineHeight && /^[\d.]+$/.test(lineHeight))
        entry.lineHeight = `leading-[${lineHeight}]`;
      const weight = declarations.get("font-weight");
      if (weight)
        entry.weight = WEIGHTS.get(resolve(weight)) ?? `font-[${resolve(weight)}]`;
      const tracking = declarations.get("letter-spacing");
      if (tracking)
        entry.tracking = `tracking-[${tracking}]`;
      const color = declarations.get("color");
      const colorToken = color && /^var\(--([\w-]+)\)$/.exec(color);
      if (colorToken)
        entry.color = `text-${colorToken[1]}`;
      for (const name of selector.split(",")) {
        const match = /^\.(typography-[\w-]+)$/.exec(name.trim());
        if (match)
          this.typography.set(match[1], entry);
      }
    }
  }
  fontSizeOf(classes) {
    let size = null;
    for (const token of classes) {
      const typography = this.typography.get(token);
      if (typography)
        size = typography.fontSize;
      const arbitrary = /^text-\[([\d.]+(?:px|rem))\]$/.exec(token);
      if (arbitrary)
        size = remPx(arbitrary[1]);
    }
    return size;
  }
  translate(classes, issues) {
    const tokens = classes.split(/\s+/).filter(Boolean);
    const fontSize = this.fontSizeOf(tokens);
    const out = [];
    for (const token of tokens)
      out.push(...this.translateOne(token, fontSize, issues));
    return out.join(" ");
  }
  translateOne(token, fontSize, issues) {
    const parts = token.split(/:(?![^[]*\])/);
    const utility = parts.pop();
    const variants = parts.length > 0 ? `${parts.join(":")}:` : "";
    for (const variant of parts) {
      if (variant.startsWith("[")) {
        issues.push({ level: "error", what: `class '${token}': arbitrary selector variants have no NSH counterpart` });
        return [];
      }
      if (variant.startsWith("peer-") || variant === "before" || variant === "after") {
        issues.push({ level: "error", what: `class '${token}': ${variant} has no NSH counterpart` });
        return [];
      }
    }
    for (const [pattern, reason] of UNKNOWN) {
      if (pattern.test(utility)) {
        issues.push({ level: "error", what: `class '${token}': ${reason}` });
        return [];
      }
    }
    if (this.stylesheetClasses.has(utility)) {
      issues.push({ level: "error", what: `class '${token}' is a rule of packages/ui's stylesheets; port what it draws` });
      return [];
    }
    const typography = this.typography.get(utility);
    if (typography) {
      return [`text-[${typography.fontSize}px]`, typography.lineHeight, typography.weight, typography.tracking, typography.color].filter((part) => Boolean(part)).map((part) => `${variants}${part}`);
    }
    if (utility.startsWith("typography-")) {
      issues.push({ level: "note", what: `class '${token}' dropped: no stylesheet of packages/ui defines it, so React draws nothing for it` });
      return [];
    }
    const arbitrary = /^(-?)([\w-]+?)-\[(.+)\](\/.+)?$/.exec(utility);
    if (!arbitrary)
      return [token];
    const [, negative, prefix, value, modifier = ""] = arbitrary;
    const variable = /^var\(--([\w-]+)\)$/.exec(value);
    if (variable) {
      if (COLOR_PREFIXES.includes(prefix) && this.tokens.has(variable[1]))
        return [`${variants}${negative}${prefix}-${variable[1]}${modifier}`];
      issues.push({ level: "error", what: `class '${token}': --${variable[1]} is ${this.tokens.has(variable[1]) ? "a color token used for a length" : "not a token of the NSH theme"}` });
      return [];
    }
    const fade = /^color-mix\(in_(?:srgb|oklab|oklch),(?:var\(--([\w-]+)\)_([\d.]+)%,transparent|transparent(?:_([\d.]+)%)?,var\(--([\w-]+)\)(?:_([\d.]+)%)?)\)$/.exec(value);
    if (fade && COLOR_PREFIXES.includes(prefix) && !modifier) {
      const name = fade[1] ?? fade[4];
      const percent = fade[2] ?? fade[5] ?? (fade[3] !== undefined ? String(100 - Number(fade[3])) : null);
      if (name && percent !== null && this.tokens.has(name)) return [`${variants}${negative}${prefix}-${name}/${percent}`];
    }
    if (/color-mix|gradient\(/.test(value)) {
      issues.push({ level: "error", what: `class '${token}': a mixed color needs a token in theme/derived.json (${value.replace(/_/g, " ")})` });
      return [];
    }
    if (/var\(/.test(value)) {
      issues.push({ level: "error", what: `class '${token}': a value built from a CSS variable (${value}) has no NSH counterpart` });
      return [];
    }
    const em = /^(-?[\d.]+)em$/.exec(value);
    if (em && !prefix.startsWith("tracking") && !prefix.startsWith("leading")) {
      if (fontSize === null) {
        issues.push({ level: "error", what: `class '${token}': an em length needs the element's font size, which its classes do not set` });
        return [];
      }
      const px = Math.round(Number(em[1]) * fontSize * 100) / 100;
      return [`${variants}${negative}${prefix}-[${px}px]${modifier}`];
    }
    return [token];
  }
}
