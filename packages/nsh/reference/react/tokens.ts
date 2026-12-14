import "@/index.css";
import { getMarkdownSyntaxVars } from "@/components/chat/markdown/markdownSyntaxVars";
import { CSSVariableGenerator } from "@/lib/theme/cssGenerator";
import { themes } from "@/lib/theme/themes";
import { getResolvedShikiTheme } from "@/lib/shiki/appThemeRegistry";

import derived from "../../theme/derived.json";

declare global {
  interface Window {
    tokenThemes: { id: string; variant: "light" | "dark" }[];
    readTokens: (id: string) => Record<string, string>;
  }
}

type Rgba = [number, number, number, number];
type Derived = string | { over: string[] } | { light: Derived; dark: Derived };
const derivedTokens: Record<string, Derived> = derived.tokens;

const probe = document.createElement("div");
document.body.appendChild(probe);
const canvas = document.createElement("canvas");
canvas.width = canvas.height = 1;
const context = canvas.getContext("2d", { willReadFrequently: true });
if (!context) throw new Error("no 2d canvas");

const rgba = (css: string): Rgba => {
  probe.style.color = "";
  probe.style.color = css;
  if (!probe.style.color) throw new Error(`not a color: ${css}`);
  context.clearRect(0, 0, 1, 1);
  context.fillStyle = "#000";
  context.fillStyle = getComputedStyle(probe).color;
  context.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
  return [r, g, b, a / 255];
};

const hex = ([r, g, b, a]: Rgba): string =>
  `#${[r, g, b, Math.round(a * 255)].map((v) => v.toString(16).padStart(2, "0")).join("")}`;

const over = (top: Rgba, under: Rgba): Rgba => {
  const a = top[3] + under[3] * (1 - top[3]);
  if (a === 0) return [0, 0, 0, 0];
  const mix = (i: number) => Math.round((top[i] * top[3] + under[i] * under[3] * (1 - top[3])) / a);
  return [mix(0), mix(1), mix(2), a];
};

const resolve = (value: Derived, dark: boolean): Rgba => {
  if (!(value instanceof Object)) return rgba(value);
  if ("over" in value) return over(rgba(value.over[0]), rgba(value.over[1]));
  return resolve(dark ? value.dark : value.light, dark);
};

const customProperties = (): string[] => {
  const names = new Set<string>();
  for (const sheet of document.styleSheets) {
    const visit = (rules: CSSRuleList) => {
      for (const rule of rules) {
        if ("style" in rule && rule.style instanceof CSSStyleDeclaration) {
          for (const name of rule.style) if (name.startsWith("--")) names.add(name);
        }
        if (rule instanceof CSSGroupingRule || rule instanceof CSSStyleRule) visit(rule.cssRules);
      }
    };
    visit(sheet.cssRules);
  }
  return [...names];
};

window.tokenThemes = themes.map((theme) => ({ id: theme.metadata.id, variant: theme.metadata.variant }));

window.readTokens = (id) => {
  const theme = themes.find((candidate) => candidate.metadata.id === id);
  if (!theme) throw new Error(`no theme ${id}`);
  new CSSVariableGenerator().apply(theme);
  const code = getResolvedShikiTheme(theme);
  const diffVars = {
    "--diffs-bg": "color-mix(in srgb, var(--surface-foreground) var(--oc-tile-tone), var(--oc-chat-background))",
    "--diffs-fg": code.fg,
    "--diffs-addition-base": code.colors?.["terminal.ansiGreen"],
    "--diffs-deletion-base": code.colors?.["terminal.ansiRed"],
  };
  for (const [name, value] of Object.entries(diffVars)) {
    if (value) document.documentElement.style.setProperty(name, value);
    else document.documentElement.style.removeProperty(name);
  }
  const root = getComputedStyle(document.documentElement);
  const tokens: Record<string, string> = {};
  for (const name of customProperties().sort()) {
    if (name.startsWith("--tw-")) continue;
    const value = root.getPropertyValue(name).trim();
    if (!value || !CSS.supports("color", value)) continue;
    tokens[name.slice(2)] = hex(rgba(`var(${name})`));
  }
  for (const name of ["font-sans", "font-mono"]) {
    const value = root.getPropertyValue(`--${name}`).trim();
    if (value) tokens[name] = value;
  }
  const markdownSyntax = getMarkdownSyntaxVars(theme);
  for (const name of ["md-syntax-inserted", "md-syntax-deleted"]) {
    tokens[name] = hex(rgba(markdownSyntax[`--${name}`]));
  }
  for (const [name, value] of Object.entries(derivedTokens)) {
    if (name in tokens) throw new Error(`derived token ${name} shadows a theme variable`);
    tokens[name] = hex(resolve(value, theme.metadata.variant === "dark"));
  }
  return tokens;
};
