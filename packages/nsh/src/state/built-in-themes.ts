import type { Theme } from "@/types/theme";
import { BUILT_IN_THEMES } from "./built-in-themes.generated";

export const DEFAULT_LIGHT_THEME_ID = "openchamber-light";
export const DEFAULT_DARK_THEME_ID = "openchamber-dark";

const RENAMED = new Map([["app-light", "flexoki-light"], ["app-dark", "flexoki-dark"]]);

function readWhenShown(metadata: Theme["metadata"], text: string): Theme {
  let read: Omit<Theme, "metadata"> | undefined;
  const look = (): Omit<Theme, "metadata"> => (read ??= JSON.parse(text));
  return {
    metadata,
    get colors() { return look().colors; },
    get config() { return look().config; },
    get corners() { return look().corners; },
    get windowTint() { return look().windowTint; },
    get background() { return look().background; },
    get parts() { return look().parts; },
    get states() { return look().states; },
  };
}

export const themes: Theme[] = BUILT_IN_THEMES.map(([metadata, look]) => readWhenShown(metadata, look));

export function getThemeById(id: string): Theme | undefined {
  const wanted = RENAMED.get(id) ?? id;
  return themes.find((theme) => theme.metadata.id === wanted);
}

export function getDefaultTheme(prefersDark: boolean): Theme {
  return getThemeById(prefersDark ? DEFAULT_DARK_THEME_ID : DEFAULT_LIGHT_THEME_ID) ?? themes[0];
}
