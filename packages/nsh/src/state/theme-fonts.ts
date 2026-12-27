import {
  CODE_FONT_OPTION_MAP, CUSTOM_FONT_ID, DEFAULT_MONO_FONT, DEFAULT_UI_FONT,
  UI_FONT_OPTION_MAP, customFontStack,
} from "@/lib/fontOptions";
import type { FontFaceSource, MonoFontOption, UiFontOption } from "@/lib/fontOptions";

export type AppFontPreferences = {
  uiFont: UiFontOption;
  monoFont: MonoFontOption;
  customUiFont: string;
  customMonoFont: string;
};

export type AppFontTokens = {
  "font-sans": string;
  "font-mono": string;
};

export type AppFontSource = {
  family: string;
  url: string;
};

const KEYWORDS_CHROMIUM_SKIPS = new Set(["ui-monospace", "ui-sans-serif", "ui-serif", "ui-rounded"]);

function familiesKept(value: string): string[] {
  const families: string[] = [];
  let current = "";
  let quote: string | null = null;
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

export function chromiumFontStack(value: string): string {
  return familiesKept(value).filter((family) => !KEYWORDS_CHROMIUM_SKIPS.has(family)).join(", ");
}

function effectivePreferences(preferences: AppFontPreferences, enterpriseMode: boolean): AppFontPreferences {
  return {
    ...preferences,
    uiFont: enterpriseMode && UI_FONT_OPTION_MAP[preferences.uiFont]?.source ? DEFAULT_UI_FONT : preferences.uiFont,
    monoFont: enterpriseMode && CODE_FONT_OPTION_MAP[preferences.monoFont]?.source ? DEFAULT_MONO_FONT : preferences.monoFont,
  };
}

export type RegisteredFamilies = ReadonlyMap<string, string>;

const withRegisteredFamily = (stack: string, source: FontFaceSource | undefined, registered: RegisteredFamilies): string => {
  const family = source && registered.get(source.family);
  return family ? stack.replace(JSON.stringify(source.family), JSON.stringify(family)) : stack;
};

export function resolveAppFontTokens(preferences: AppFontPreferences, enterpriseMode: boolean, registered: RegisteredFamilies): AppFontTokens {
  const effective = effectivePreferences(preferences, enterpriseMode);
  const defaultUi = UI_FONT_OPTION_MAP[DEFAULT_UI_FONT].stack;
  const defaultMono = CODE_FONT_OPTION_MAP[DEFAULT_MONO_FONT].stack;
  const chosenUi = effective.uiFont === CUSTOM_FONT_ID
    ? customFontStack(effective.customUiFont, defaultUi)
    : UI_FONT_OPTION_MAP[effective.uiFont]?.stack ?? defaultUi;
  const chosenMono = effective.monoFont === CUSTOM_FONT_ID
    ? customFontStack(effective.customMonoFont, defaultMono)
    : CODE_FONT_OPTION_MAP[effective.monoFont]?.stack ?? defaultMono;
  return {
    "font-sans": chromiumFontStack(withRegisteredFamily(chosenUi, UI_FONT_OPTION_MAP[effective.uiFont]?.source, registered)),
    "font-mono": chromiumFontStack(withRegisteredFamily(chosenMono, CODE_FONT_OPTION_MAP[effective.monoFont]?.source, registered)),
  };
}

const jsdelivrFile = (packageName: string, fileName: string) => {
  const encoded = encodeURIComponent(packageName).replace("%40", "@").replace("%2F", "/");
  return `https://cdn.jsdelivr.net/npm/${encoded}/files/${fileName}`;
};

function sourceFiles(source: FontFaceSource): AppFontSource[] {
  if ("weightRange" in source) {
    return [{ family: source.family, url: jsdelivrFile(source.packageName, `${source.filePrefix}-latin-wght-normal.woff2`) }];
  }
  if ("urls" in source) {
    return source.weights.flatMap((weight) => {
      const url = source.urls[weight];
      return url ? [{ family: source.family, url }] : [];
    });
  }
  return source.weights.map((weight) => ({
    family: source.family,
    url: jsdelivrFile(source.packageName, `${source.filePrefix}-latin-${weight}-normal.woff2`),
  }));
}

export type FontPolicy = { known: boolean; enterpriseMode: boolean };

export function appFontSources(preferences: AppFontPreferences, { known, enterpriseMode }: FontPolicy): AppFontSource[] {
  if (!known) return [];
  const effective = effectivePreferences(preferences, enterpriseMode);
  const ui = UI_FONT_OPTION_MAP[effective.uiFont]?.source;
  const mono = CODE_FONT_OPTION_MAP[effective.monoFont]?.source;
  return [
    ...(ui ? sourceFiles(ui) : []),
    ...(mono ? sourceFiles(mono) : []),
  ];
}
