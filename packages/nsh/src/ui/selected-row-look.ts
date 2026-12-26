import { context, type StyleProp, type ViewStyle } from "nsh";
import { useOptionalThemeSystem } from "@/contexts/useThemeSystem";
import { themes } from "@/lib/theme/themes";
import type { ThemeParts } from "@/types/theme";

import { useHook } from "../state/hooks/use-hook";

type RowParts = ThemeParts["sessionRow"];

export type SelectedLook = { fill: string; title: string; themeTitle: string | undefined; row?: RowParts; builtIn?: boolean };

export type RowActivity = "waiting" | "busy" | "failed" | "idle";

export type RowState = { current: boolean; activity: RowActivity; rtl: boolean };

export const SELECTED_TITLE = "text-interactive-selection-foreground";

export const PLAIN_SELECTED_LOOK: SelectedLook = { fill: "bg-oc-selected", title: SELECTED_TITLE, themeTitle: undefined };

export const SelectedRowLook = context<() => SelectedLook>(() => PLAIN_SELECTED_LOOK);

const textClass = (color: string | undefined) => color ? `text-[${color.trim().replace(/\s+/g, "_")}]` : undefined;

export function themeRowText(look: SelectedLook, state: Omit<RowState, "rtl">): string | undefined {
  const activity = state.activity === "idle" ? undefined : look.row?.[state.activity];
  return (state.current ? look.themeTitle : undefined) ?? textClass(activity?.foreground);
}

export function themeRowStyle(look: SelectedLook, state: RowState): StyleProp<ViewStyle> {
  const { row, builtIn } = look;
  if (!row || (state.current && builtIn)) return undefined;
  const activity = state.activity === "idle" ? undefined : row[state.activity];
  const backgroundColor = (state.current ? row.selectedBackground : undefined) ?? activity?.background;
  const edge = state.current ? row.selectedEdge : undefined;
  const style: ViewStyle = {};
  if (backgroundColor) style.backgroundColor = backgroundColor;
  if (edge) {
    const width = `${edge.width ?? 1}px`;
    style.backgroundImage = `linear-gradient(to ${state.rtl ? "left" : "right"}, ${edge.color} ${width}, transparent ${width})`;
  }
  return style;
}

export function useSelectedLook(otherwise: string, titleFrom: "any theme" | "built-in themes" = "any theme"): () => SelectedLook {
  const theme = useHook(() => useOptionalThemeSystem()?.currentTheme);
  return () => {
    const current = theme();
    const builtIn = Boolean(current && themes.includes(current));
    const color = builtIn || titleFrom === "any theme" ? current?.parts?.sessionRow?.selectedForeground : undefined;
    const themeTitle = textClass(color);
    const titles = { title: themeTitle ?? SELECTED_TITLE, themeTitle, row: current?.parts?.sessionRow, builtIn };
    if (!current || !builtIn) return { fill: otherwise, ...titles };
    return { fill: current.metadata.variant === "light" ? "bg-foreground/7" : "bg-foreground/13", ...titles };
  };
}
