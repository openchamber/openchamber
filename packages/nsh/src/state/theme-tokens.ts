import { chartSeriesColors } from "@/components/chat/lib/visualKit";
import { getMarkdownSyntaxVars } from "@/components/chat/markdown/markdownSyntaxVars";
import { CSSVariableGenerator } from "@/lib/theme/cssGenerator";
import type { Theme } from "@/types/theme";
import derived from "../../theme/derived.json";
import { colorHex, composite, parseColor } from "./theme-color";
import { chromiumFontStack } from "./theme-fonts";

// Root colors from design-system.css, index.css and the Tailwind palette.
// The Chromium fixture comparison keeps these defaults and aliases in step.
const root = {
  "brand-canary": "oklch(0.46 0.194 264.1)",
  "brand-canary-foreground": "oklch(0.899 0.186 97.9)",
  "color-black": "#000",
  "color-white": "#fff",
  "color-muted-foreground": "var(--muted-foreground)",
  "color-red-50": "#fef2f2",
  "color-red-100": "#ffe2e2",
  "color-red-600": "#e7000b",
  "color-red-700": "#c10007",
  "color-red-800": "#9f0712",
  "oc-chat-background": "var(--surface-background)",
  "oc-edge-muted": "color-mix(in srgb, var(--interactive-border) 40%, transparent)",
  "oc-edge": "color-mix(in srgb, var(--interactive-border) 70%, transparent)",
  "oc-edge-strong": "var(--interactive-border)",
  "oc-file-tree-row-fill": "transparent",
  "oc-scrollbar-thumb": "oklch(0.32 0.03 50 / 0.18)",
  "oc-scrollbar-thumb-hover": "oklch(0.32 0.03 50 / 0.36)",
  "oc-text-selection": "var(--interactive-selection)",
  "font-sans": '-apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif',
  "font-mono": 'ui-monospace, "SFMono-Regular", "Menlo", "Cascadia Mono", "Segoe UI Mono", monospace',
};

const light = {
  "chart-1": "oklch(0.58 0.15 230)",
  "chart-2": "oklch(0.58 0.15 145)",
  "chart-3": "oklch(0.65 0.2 55)",
  "chart-4": "oklch(0.55 0.18 30)",
  "chart-5": "oklch(0.6 0.16 85)",
  "oc-elevation-ring": "rgb(0 0 0 / 0.14)",
  "oc-glass-popover-opacity": "50%",
  "oc-glass-tooltip-opacity": "62%",
  "oc-tile-tone": "4%",
};

const dark = {
  "chart-1": "oklch(0.68 0.12 230)",
  "chart-2": "oklch(0.68 0.12 145)",
  "chart-3": "oklch(0.7 0.13 95)",
  "chart-4": "oklch(0.65 0.14 45)",
  "chart-5": "oklch(0.68 0.12 55)",
  "oc-scrollbar-thumb": "oklch(0.6 0.02 80 / 0.18)",
  "oc-scrollbar-thumb-hover": "oklch(0.6 0.02 80 / 0.36)",
  "oc-elevation-ring": "rgb(255 255 255 / 0.08)",
  "oc-glass-popover-opacity": "52%",
  "oc-glass-tooltip-opacity": "64%",
  "oc-tile-tone": "3%",
};

type Derived = string | { over: string[] } | { light: Derived; dark: Derived };
const derivedTokens: Record<string, Derived> = derived.tokens;

export function resolveThemeTokens(theme: Theme): Record<string, string> {
  const variant = theme.metadata.variant;
  const variables = new Map(Object.entries({ ...root, ...(variant === "dark" ? dark : light) }));
  chartSeriesColors(theme).forEach((color, index) => {
    variables.set(`oc-series-${index + 1}`, color);
  });
  const important = new Set<string>();
  for (const line of new CSSVariableGenerator().generate(theme).split("\n")) {
    const match = /^\s*--([\w-]+):\s*(.*?)( !important)?;$/.exec(line);
    if (!match || (important.has(match[1]) && !match[3])) continue;
    variables.set(match[1], match[2]);
    if (match[3]) important.add(match[1]);
  }
  const markdown = getMarkdownSyntaxVars(theme);
  variables.set("md-syntax-inserted", markdown["--md-syntax-inserted"]);
  variables.set("md-syntax-deleted", markdown["--md-syntax-deleted"]);
  // Matches the diff inputs on the Chromium token page.
  const opaque = (color: string) => color.replace(/^(#[\da-f]{6})[\da-f]{2}$/i, "$1");
  const diff = new Map([
    ["diffs-bg", opaque(theme.colors.syntax.base.background)],
    ["diffs-fg", opaque(theme.colors.syntax.base.foreground)],
    ["diffs-addition-base", markdown["--md-syntax-inserted"]],
    ["diffs-deletion-base", markdown["--md-syntax-deleted"]],
  ]);
  const expand = (value: string, seen: readonly string[] = [], depth = 0): string => {
    if (depth > 24) return "";
    const next = value.replace(/var\(\s*--([\w-]+)(?:\s*,\s*([^()]*))?\s*\)/g, (_, name: string, fallback: string | undefined) => {
      const replacement = diff.get(name) ?? variables.get(name);
      return replacement === undefined || seen.includes(name) ? fallback ?? "" : expand(replacement, [...seen, name], depth + 1);
    });
    return next !== value && next.includes("var(") ? expand(next, seen, depth + 1) : next;
  };
  const read = (value: string) => parseColor(expand(value), variant);
  const resolve = (value: Derived): ReturnType<typeof read> => {
    if (typeof value === "string") return read(value);
    if (!("over" in value)) return resolve(value[variant]);
    const top = read(value.over[0]), under = read(value.over[1]);
    return top && under && composite(top, under);
  };
  const tokens: Record<string, string> = {};
  for (const [name, value] of variables) {
    const color = read(value);
    if (color) tokens[name] = colorHex(color);
  }
  for (const [name, value] of Object.entries(derivedTokens)) {
    const color = resolve(value);
    if (color) tokens[name] = colorHex(color);
  }
  for (const name of ["font-sans", "font-mono"]) {
    const font = variables.get(name);
    if (font) tokens[name] = chromiumFontStack(font);
  }
  return tokens;
}

const SELECTION_GROUNDS = { "oc-text-selection": "oc-composer-background", "field-selection": "field-bg" };

export function fieldSelectionTokens(tokens: Record<string, string>, os: string): Record<string, string> {
  if (os !== "windows") return {};
  const read = (name: string) => parseColor(tokens[name] ?? "", "light");
  const page = read("surface-background");
  return Object.fromEntries(Object.entries(SELECTION_GROUNDS).flatMap(([name, ground]) => {
    const selection = read(name), under = read(ground);
    return selection && under && page ? [[name, colorHex({ ...composite(selection, composite(under, page)), alpha: 1 })]] : [];
  }));
}
