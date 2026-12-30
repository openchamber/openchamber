import React from 'react';
import { useFontPreferences } from '@/hooks/useFontPreferences';
import { CODE_FONT_OPTION_MAP, CUSTOM_FONT_ID, DEFAULT_MONO_FONT, DEFAULT_UI_FONT, UI_FONT_OPTION_MAP, UI_FONT_WEIGHT_VALUES, customFontStack, hostedFontId, hostedFontStack } from '@/lib/fontOptions';
import { loadMonoFont, loadUiFont, resetHostedFonts, syncHostedFonts } from '@/lib/fontLoader';
import { useUIStore } from '@/stores/useUIStore';
import { subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';

const withThemeFont = (variable: string, stack: string) => `var(${variable}, ${stack}), ${stack}`;

export function useAppFontEffects() {
  const { uiFont, monoFont, customUiFont, customMonoFont } = useFontPreferences();
  const uiFontWeight = useUIStore((state) => state.uiFontWeight);
  const [runtimeEpoch, setRuntimeEpoch] = React.useState(0);

  React.useEffect(() => subscribeRuntimeEndpointChanged(() => {
    resetHostedFonts();
    setRuntimeEpoch((current) => current + 1);
  }), []);

  React.useLayoutEffect(() => {
    if (!globalThis.document) {
      return;
    }

    const root = document.documentElement;
    const defaultUiStack = UI_FONT_OPTION_MAP[DEFAULT_UI_FONT].stack;
    const defaultMonoStack = CODE_FONT_OPTION_MAP[DEFAULT_MONO_FONT].stack;
    const uiHostedId = hostedFontId(uiFont);
    const monoHostedId = hostedFontId(monoFont);
    const chosenUiStack = uiHostedId ? hostedFontStack(uiHostedId, defaultUiStack) : uiFont === CUSTOM_FONT_ID
      ? customFontStack(customUiFont, defaultUiStack)
      : UI_FONT_OPTION_MAP[uiFont]?.stack ?? defaultUiStack;
    const chosenMonoStack = monoHostedId ? hostedFontStack(monoHostedId, defaultMonoStack) : monoFont === CUSTOM_FONT_ID
      ? customFontStack(customMonoFont, defaultMonoStack)
      : CODE_FONT_OPTION_MAP[monoFont]?.stack ?? defaultMonoStack;
    const uiStack = uiFont === DEFAULT_UI_FONT ? withThemeFont('--theme-font-ui', chosenUiStack) : chosenUiStack;
    const monoStack = monoFont === DEFAULT_MONO_FONT ? withThemeFont('--theme-font-code', chosenMonoStack) : chosenMonoStack;
    if (!uiHostedId) void loadUiFont(uiFont);
    if (!monoHostedId) void loadMonoFont(monoFont);
    void syncHostedFonts([uiFont, monoFont]).then((results) => {
      const state = useUIStore.getState();
      if (uiHostedId && results.get(uiHostedId) === 'not-found' && state.uiFont === uiFont) state.setUiFont(DEFAULT_UI_FONT);
      if (monoHostedId && results.get(monoHostedId) === 'not-found' && state.monoFont === monoFont) state.setMonoFont(DEFAULT_MONO_FONT);
    }).catch((error) => {
      console.warn('Failed to synchronize hosted fonts', error);
    });

    root.style.setProperty('--font-sans', uiStack);
    root.style.setProperty('--font-heading', uiStack);
    root.style.setProperty('--font-family-sans', uiStack);
    root.style.setProperty('--font-mono', monoStack);
    root.style.setProperty('--font-family-mono', monoStack);
    root.style.setProperty('--ui-regular-font-weight', String(UI_FONT_WEIGHT_VALUES[uiFontWeight] ?? 400));

    if (document.body) {
      document.body.style.fontFamily = uiStack;
    }
  }, [uiFont, monoFont, customUiFont, customMonoFont, uiFontWeight, runtimeEpoch]);
}
