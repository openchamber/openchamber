import { expect, test } from "nsh/test";

import { themes } from "@/lib/theme/themes";
import { THEME_FILE_URLS } from "../../src/state/theme-files.generated";
import { mergeThemeLibrary } from "../../src/state/theme-library";
import { hasUnsupportedThemeLook } from "../../src/state/theme-look";
import { resolveThemeTokens } from "../../src/state/theme-tokens";
import { dotPatternLayout } from "../../src/ui/theme-backdrop-geometry";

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

function paintedBytes(hex: string): number[] {
  const bytes = hex.slice(1).match(/../g)?.map((pair) => parseInt(pair, 16)) ?? [];
  if (bytes.length !== 4) throw new Error(`Expected an RGBA token: ${hex}`);
  const alpha = bytes[3];
  return [...bytes.slice(0, 3).map((channel) => Math.round(channel * alpha / 255)), alpha];
}

test("runtime theme tokens match the Chromium palette for every built-in appearance", async () => {
  const fixtures = new Map<string, Record<"light" | "dark", Record<string, string>>>();
  for (const [family, url] of THEME_FILE_URLS) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Missing Chromium fixture for ${family}`);
    fixtures.set(family, (await response.json()).cssVars);
  }
  const differences: string[] = [];
  for (const theme of themes) {
    const { id, variant } = theme.metadata;
    const expected = fixtures.get(id.replace(/-(light|dark)$/, ""))?.[variant];
    if (!expected) throw new Error(`Missing Chromium tokens for ${id}`);
    const actual = resolveThemeTokens(theme);
    for (const key of new Set([...Object.keys(expected), ...Object.keys(actual)])) {
      const reference = expected[key], token = actual[key];
      if (reference === token) continue;
      if (reference?.startsWith("#") && token?.startsWith("#")) {
        const channels = paintedBytes(reference), result = paintedBytes(token);
        if (channels.every((channel, i) => Math.abs(channel - result[i]) <= 1)) continue;
      }
      differences.push(`${id} ${key}: ${reference} → ${token}`);
    }
  }
  expect(differences).toEqual([]);
});
