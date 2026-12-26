import { context } from "nsh";
import { useOptionalThemeSystem } from "@/contexts/useThemeSystem";
import { themes } from "@/lib/theme/themes";

import { useHook } from "../state/hooks/use-hook";

export const SelectedRowFill = context<() => string>(() => "bg-oc-selected");

export function useBuiltinSelectedFill(otherwise: string): () => string {
  const theme = useHook(() => useOptionalThemeSystem()?.currentTheme);
  return () => {
    const current = theme();
    if (!current || !themes.includes(current)) return otherwise;
    return current.metadata.variant === "light" ? "bg-foreground/7" : "bg-foreground/13";
  };
}
