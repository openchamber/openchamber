import { host, signal, View } from "nsh";
import type { Theme, ThemeMode } from "@/types/theme";

import { showLocale } from "../../src/lib/i18n";
import { ThemeAppearancePicker } from "../../src/ui/theme-appearance-picker";
import { themeAppearancePickerStates, themeContext, type ThemeAppearancePickerState } from "../../src/ui/theme-appearance-picker.states";
import { probe } from "../probe";

const variant = signal<Theme["metadata"]["variant"] | null>(null);

function Frame({ state }: { state: ThemeAppearancePickerState }) {
  const base = themeContext(state);
  const available = signal(base.availableThemes);
  const mode = signal(state.mode);
  const light = signal(base.lightThemeId);
  const dark = signal(base.darkThemeId);
  return (
    <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
      <ThemeAppearancePicker
        testID={state.id}
        layoutDirection={state.direction}
        variantTab={variant()}
        onVariantTabChange={(next) => variant.set(next)}
        themeSystem={{
          ...base,
          get availableThemes() { return available(); },
          get themeMode() { return mode(); },
          get lightThemeId() { return light(); },
          get darkThemeId() { return dark(); },
          setThemeMode: (next: ThemeMode) => {
            probe(`${state.id}:mode:${next}`)();
            mode.set(next);
          },
          setLightThemePreference: (id) => {
            probe(`${state.id}:light:${id}`)();
            light.set(id);
          },
          setDarkThemePreference: (id) => {
            probe(`${state.id}:dark:${id}`)();
            dark.set(id);
          },
          deleteImportedTheme: async (id) => {
            probe(`${state.id}:delete:${id}`)();
            if (state.imported === "deleting") await new Promise<void>(() => undefined);
            if (state.imported === "error") throw new Error("Delete failed");
            available.set(available().filter((theme) => theme.metadata.id !== id));
          },
        }}
        isThemePackageFile={(name) => name.toLowerCase().endsWith(".octheme")}
        exportTheme={async (id) => probe(`${state.id}:export:${id}`)()}
      />
    </View>
  );
}

export function ThemeAppearancePickerFixture() {
  const translated = host.params.locale === "ar";
  const ready = signal(!translated);
  if (translated) void showLocale("ar").then(() => ready.set(true));
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {ready() ? themeAppearancePickerStates.map((state) => <Frame state={state} />) : null}
    </View>
  );
}
