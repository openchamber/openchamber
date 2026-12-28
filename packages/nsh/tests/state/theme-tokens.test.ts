import { expect, test } from "nsh/test";

import { themes } from "@/lib/theme/themes";
import { THEME_FILE_URLS } from "../../src/state/theme-files.generated";
import { mergeThemeLibrary } from "../../src/state/theme-library";
import { hasUnsupportedThemeLook } from "../../src/state/theme-look";
import { colorHex, composite, parseColor } from "../../src/state/theme-color";
import { fieldSelectionTokens, resolveThemeTokens } from "../../src/state/theme-tokens";
import { dotPatternLayout } from "../../src/ui/theme-backdrop-geometry";
import { reactColorSteps } from "../helpers/react-box";

test("an imported palette replaces the built-in with the same id until it is removed", () => {
  const builtIn = themes[0];
  const imported = { ...builtIn, metadata: { ...builtIn.metadata, name: "Custom palette" } };
  expect(mergeThemeLibrary([imported], [builtIn, themes[1]])).toEqual([imported, themes[1]]);
  expect(mergeThemeLibrary([], [builtIn, themes[1]])).toEqual([builtIn, themes[1]]);
});

test("dense backdrop dots have a draw budget and ordinary patterns retain their spacing", () => {
  expect(dotPatternLayout({ width: 320, height: 72 }, 16)).toEqual({ spacing: 16, columns: 20, rows: 5 });
  const { columns, rows } = dotPatternLayout({ width: 3840, height: 2160 }, 8);
  expect(columns * rows <= 16_384).toBe(true);
  expect(columns > rows && rows > 0).toBe(true);
});

test("the package notice identifies unsupported styles without warning about supported backdrop layers", () => {
  const theme = { ...themes[0], config: undefined, corners: 1, background: { image: "cover.webp", dim: 0.25 } };
  expect(hasUnsupportedThemeLook(theme)).toBe(false);
  expect(hasUnsupportedThemeLook({ ...theme, corners: 0 })).toBe(true);
  expect(hasUnsupportedThemeLook({ ...theme, config: { transitions: { fast: "100ms" } } })).toBe(true);
  expect(hasUnsupportedThemeLook({ ...theme, parts: { header: { background: "#123456" } } })).toBe(true);
  expect(hasUnsupportedThemeLook({ ...theme, fontFiles: { ui: "custom.woff2" } })).toBe(true);
});

// A channel at 255 comes back from Oklab a hair inside or outside sRGB, and Chromium stores the two differently.
const GAMUT_EDGE = [
  "aura-dark match-mark: #9f78ff40 → #a277ff40 (1 step)",
  "aura-dark status-warning-10: #ffc4801a → #ffca851a (1 step)",
  "dracula-dark status-warning-10: #ffb16c1a → #ffb86c1a (1 step)",
  "material-dark match-mark: #83a7ff40 → #82aaff40 (1 step)",
  "nightowl-dark match-mark: #83a7ff40 → #82aaff40 (1 step)",
];

test("runtime theme tokens match the Chromium palette for every built-in appearance", async () => {
  const fixtures = new Map<string, Record<"light" | "dark", Record<string, string>>>();
  for (const [family, url] of THEME_FILE_URLS) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Missing Chromium fixture for ${family}`);
    fixtures.set(family, (await response.json()).cssVars);
  }
  const differences: { steps: number | null; text: string }[] = [];
  for (const theme of themes) {
    const { id, variant } = theme.metadata;
    const expected = fixtures.get(id.replace(/-(light|dark)$/, ""))?.[variant];
    if (!expected) throw new Error(`Missing Chromium tokens for ${id}`);
    const actual = resolveThemeTokens(theme);
    for (const key of new Set([...Object.keys(expected), ...Object.keys(actual)])) {
      const reference = expected[key], token = actual[key];
      if (reference === token) continue;
      const steps = reactColorSteps(token, reference);
      if (steps === 0) continue;
      const size = steps === null ? "" : ` (${steps} ${steps === 1 ? "step" : "steps"})`;
      differences.push({ steps, text: `${id} ${key}: ${reference} → ${token}${size}` });
    }
  }
  // Names, fonts and missing tokens come first, then colors from the largest difference down.
  differences.sort((a, b) => (b.steps ?? 256) - (a.steps ?? 256) || a.text.localeCompare(b.text));
  expect(differences.map(({ text }) => text)).toEqual(GAMUT_EDGE);
});

test("a near-grey color in a custom theme gives no hue to an oklch mix, as in Chromium", () => {
  const mixed = (value: string) => {
    const color = parseColor(value, "dark");
    return color && colorHex(color);
  };
  expect(mixed("color-mix(in oklch, #7f8080 50%, #ff0000)")).toBe("#c66355ff");
  expect(mixed("color-mix(in oklch, #ebe7dc 55%, #da7c47)")).toBe("#e9b69cff");
});

test("a diff lies on an opaque background when a custom theme's code background is translucent", () => {
  const [theme] = themes;
  const { colors } = theme, { syntax } = colors, { base } = syntax;
  const opaque = resolveThemeTokens(theme);
  const faded = { ...base, background: `${base.background}80`, foreground: `${base.foreground}80` };
  const translucent = resolveThemeTokens({ ...theme, colors: { ...colors, syntax: { ...syntax, base: faded } } });
  for (const name of ["diff-bg", "diff-line-added-bg", "diff-fg-number"]) expect(translucent[name]).toBe(opaque[name]);
});

test("selected text in a field is opaque and readable on Windows, whose field drops a color's alpha, and stays as it is elsewhere", () => {
  for (const theme of themes) {
    const tokens = resolveThemeTokens(theme), windows = fieldSelectionTokens(tokens, "windows");
    const color = (value: string) => {
      const parsed = parseColor(value, theme.metadata.variant);
      if (!parsed) throw new Error(`${theme.metadata.id} has no color ${value}`);
      return parsed;
    };
    for (const [name, ground] of [["oc-text-selection", "oc-composer-background"], ["field-selection", "field-bg"]]) {
      expect(tokens[name]).toBe(tokens["interactive-selection"]);
      expect(windows[name]).toBe(colorHex(composite(color(tokens[name]), color(tokens[ground]))));
      expect(windows[name].slice(7)).toBe("ff");
      const letters = color(tokens["surface-foreground"]).rgb, behind = color(windows[name]).rgb;
      expect(Math.max(...letters.map((channel, i) => Math.abs(channel - behind[i]))) > 0.25).toBe(true);
    }
    for (const os of ["macos", "linux", "web"]) expect(fieldSelectionTokens(tokens, os)).toEqual({});
  }
});

test("a translucent composer in a custom theme still gives Windows an opaque selection", () => {
  const tokens = { "surface-background": "#ffffff", "oc-composer-background": "#00000080", "oc-text-selection": "#26252120" };
  expect(fieldSelectionTokens(tokens, "windows")).toEqual({ "oc-text-selection": "#747473ff" });
});
