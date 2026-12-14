import { useLayoutEffect } from "react";

import {
  CODE_FONT_OPTION_MAP, CUSTOM_FONT_ID, DEFAULT_MONO_FONT, DEFAULT_UI_FONT,
  UI_FONT_OPTION_MAP, UI_FONT_WEIGHT_VALUES, customFontStack,
} from "@/lib/fontOptions";
import type { FontFaceSource, MonoFontOption, UiFontOption, UiFontWeight } from "@/lib/fontOptions";
import { useUIStore } from "@/stores/useUIStore";

type FontPreferences = {
  uiFont: UiFontOption;
  monoFont: MonoFontOption;
  customUiFont: string;
  customMonoFont: string;
  uiFontWeight: UiFontWeight;
};

type ThemeFonts = { ui?: string; mono?: string };
type NativeFontTarget = {
  themeFonts?: ThemeFonts;
  apply: (vars: ReturnType<typeof resolveAppFontVariables>) => void;
  loadFont?: (source: FontFaceSource) => void;
};

export function resolveAppFontVariables(preferences: FontPreferences, themeFonts?: ThemeFonts) {
  const { uiFont, monoFont, customUiFont, customMonoFont, uiFontWeight } = preferences;
  const defaultUi = UI_FONT_OPTION_MAP[DEFAULT_UI_FONT].stack;
  const defaultMono = CODE_FONT_OPTION_MAP[DEFAULT_MONO_FONT].stack;
  const chosenUi = uiFont === CUSTOM_FONT_ID ? customFontStack(customUiFont, defaultUi) : UI_FONT_OPTION_MAP[uiFont]?.stack ?? defaultUi;
  const chosenMono = monoFont === CUSTOM_FONT_ID ? customFontStack(customMonoFont, defaultMono) : CODE_FONT_OPTION_MAP[monoFont]?.stack ?? defaultMono;
  const ui = uiFont === DEFAULT_UI_FONT && themeFonts?.ui ? `${themeFonts.ui}, ${chosenUi}` : chosenUi;
  const mono = monoFont === DEFAULT_MONO_FONT && themeFonts?.mono ? `${themeFonts.mono}, ${chosenMono}` : chosenMono;
  return {
    "font-sans": ui,
    "font-heading": ui,
    "font-family-sans": ui,
    "font-mono": mono,
    "font-family-mono": mono,
    "ui-regular-font-weight": UI_FONT_WEIGHT_VALUES[uiFontWeight] ?? 400,
  };
}

export function useAppFontEffects(target?: NativeFontTarget, enterpriseMode = false): void {
  const storedUi = useUIStore((state) => state.uiFont);
  const storedMono = useUIStore((state) => state.monoFont);
  const customUiFont = useUIStore((state) => state.customUiFont);
  const customMonoFont = useUIStore((state) => state.customMonoFont);
  const uiFontWeight = useUIStore((state) => state.uiFontWeight);
  const uiFont = enterpriseMode && UI_FONT_OPTION_MAP[storedUi]?.source ? DEFAULT_UI_FONT : storedUi;
  const monoFont = enterpriseMode && CODE_FONT_OPTION_MAP[storedMono]?.source ? DEFAULT_MONO_FONT : storedMono;

  useLayoutEffect(() => {
    if (!target) return;
    const uiSource = UI_FONT_OPTION_MAP[uiFont]?.source;
    const monoSource = CODE_FONT_OPTION_MAP[monoFont]?.source;
    if (uiSource) target.loadFont?.(uiSource);
    if (monoSource) target.loadFont?.(monoSource);
    target.apply(resolveAppFontVariables({ uiFont, monoFont, customUiFont, customMonoFont, uiFontWeight }, target.themeFonts));
  }, [customMonoFont, customUiFont, monoFont, target, uiFont, uiFontWeight]);
}
