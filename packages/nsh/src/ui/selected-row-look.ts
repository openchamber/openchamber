import { context } from "nsh";
import { useOptionalThemeSystem } from "@/contexts/useThemeSystem";
import { themes } from "@/lib/theme/themes";

import { useHook } from "../state/hooks/use-hook";

export type SelectedLook = { fill: string; title: string; themeTitle: string | undefined };

export const SELECTED_TITLE = "text-interactive-selection-foreground";

export const PLAIN_SELECTED_LOOK: SelectedLook = { fill: "bg-oc-selected", title: SELECTED_TITLE, themeTitle: undefined };

export const SelectedRowLook = context<() => SelectedLook>(() => PLAIN_SELECTED_LOOK);

export function useSelectedLook(otherwise: string, titleFrom: "any theme" | "built-in themes" = "any theme"): () => SelectedLook {
  const theme = useHook(() => useOptionalThemeSystem()?.currentTheme);
  return () => {
    const current = theme();
    const builtIn = Boolean(current && themes.includes(current));
    const color = builtIn || titleFrom === "any theme" ? current?.parts?.sessionRow?.selectedForeground : undefined;
    const themeTitle = color ? `text-[${color.trim().replace(/\s+/g, "_")}]` : undefined;
    const titles = { title: themeTitle ?? SELECTED_TITLE, themeTitle };
    if (!current || !builtIn) return { fill: otherwise, ...titles };
    return { fill: current.metadata.variant === "light" ? "bg-foreground/7" : "bg-foreground/13", ...titles };
  };
}
