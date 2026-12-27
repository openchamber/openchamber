import { expect, test } from "nsh/test";

import { CODE_FONT_OPTIONS, UI_FONT_OPTIONS } from "@/lib/fontOptions";
import manifest from "../../nsh.json";
import { appFontSources, resolveAppFontTokens } from "../../src/state/theme-fonts";

const system = { uiFont: "system", monoFont: "system-mono", customUiFont: "", customMonoFont: "" } as const;
const unregistered = new Map<string, string>();
const SANS = '-apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif';
const MONO = '"SFMono-Regular", "Menlo", "Cascadia Mono", "Segoe UI Mono", monospace';

test("the default font tokens follow React's stacks, not a theme's configured fonts", () => {
  expect(resolveAppFontTokens(system, false, unregistered)).toEqual({ "font-sans": SANS, "font-mono": MONO });
});

test("a chosen interface or code font replaces the default stack and custom names keep the fallback", () => {
  expect(resolveAppFontTokens({ ...system, uiFont: "inter", monoFont: "jetbrains-mono" }, false, unregistered)).toMatchObject({
    "font-sans": '"Inter", "SF Pro Text", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    "font-mono": '"JetBrains Mono", "SFMono-Regular", "Menlo", monospace',
  });
  expect(resolveAppFontTokens({ ...system, uiFont: "custom", monoFont: "custom", customUiFont: "My Sans", customMonoFont: "My Mono" }, false, unregistered)).toMatchObject({
    "font-sans": `"My Sans", ${SANS}`,
    "font-mono": `"My Mono", ${MONO}`,
  });
});

test("enterprise mode falls back from a source font while a custom installed family stays", () => {
  expect(resolveAppFontTokens({ ...system, uiFont: "inter", monoFont: "jetbrains-mono" }, true, unregistered)).toMatchObject({
    "font-sans": SANS,
    "font-mono": MONO,
  });
  expect(resolveAppFontTokens({ ...system, uiFont: "custom", customUiFont: "My Sans" }, true, unregistered)["font-sans"]).toBe(`"My Sans", ${SANS}`);
});

test("source font URLs match the files React loads", () => {
  expect(appFontSources({ ...system, uiFont: "inter", monoFont: "jetbrains-mono" }, { known: true, enterpriseMode: false })).toEqual([
    { family: "Inter", url: "https://cdn.jsdelivr.net/npm/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2" },
    { family: "JetBrains Mono", url: "https://cdn.jsdelivr.net/npm/@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2" },
  ]);
  expect(appFontSources({ ...system, uiFont: "inter" }, { known: true, enterpriseMode: true })).toEqual([]);
});

test("a font whose file carries another family name is asked for by that name", () => {
  const chosen = { ...system, uiFont: "geist-sans", monoFont: "commit-mono" } as const;
  const tokens = resolveAppFontTokens(chosen, false, new Map([["Geist Sans", "Geist"], ["Commit Mono", "CommitMono"]]));
  expect(tokens["font-sans"].startsWith('"Geist", ')).toBe(true);
  expect(tokens["font-mono"].startsWith('"CommitMono", ')).toBe(true);
});

test("the app may download exactly the offered font files from the font host", () => {
  const offered = [
    ...UI_FONT_OPTIONS.flatMap(({ id }) => appFontSources({ ...system, uiFont: id }, { known: true, enterpriseMode: false })),
    ...CODE_FONT_OPTIONS.flatMap(({ id }) => appFontSources({ ...system, monoFont: id }, { known: true, enterpriseMode: false })),
  ].map(({ url }) => url);
  const grants = manifest.capabilities.network.http.filter(({ host }) => host === "cdn.jsdelivr.net");
  expect(grants).toHaveLength(1);
  expect(grants[0].schemes).toEqual(["https"]);
  expect(grants[0].methods).toEqual(["GET"]);
  expect((grants[0].paths ?? []).map((path) => `https://cdn.jsdelivr.net${path}`).sort()).toEqual([...offered].sort());
});

test("nothing is downloaded before the enterprise policy is known, nor under it", () => {
  const chosen = { ...system, uiFont: "inter", monoFont: "fira-code" } as const;
  expect(appFontSources(chosen, { known: false, enterpriseMode: false })).toEqual([]);
  expect(appFontSources(chosen, { known: true, enterpriseMode: true })).toEqual([]);
  expect(appFontSources(chosen, { known: true, enterpriseMode: false })).toHaveLength(2);
});
