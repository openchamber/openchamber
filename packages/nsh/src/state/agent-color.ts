import type { Theme } from "@/types/theme";

import { colorHex, parseColor } from "./theme-color";

const camel = (token: string) => token.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());

export function themeColor(color: string, theme: Theme): string {
  const token = /^var\(--([\w-]+)\)$/.exec(color)?.[1];
  if (!token) return color;
  if (token === "muted-foreground") return theme.colors.surface.mutedForeground;
  const [group, ...rest] = token.split("-");
  const key = camel(rest.join("-"));
  const palette = group === "status" ? theme.colors.status : group === "syntax" ? theme.colors.syntax.base : null;
  const value = palette ? Object.entries(palette).find(([name]) => name === key)?.[1] : undefined;
  return typeof value === "string" ? value : color;
}

export function restingColor(color: string, theme: Theme): string | undefined {
  const mixed = parseColor(`color-mix(in oklab, ${themeColor(color, theme)} 55%, ${theme.colors.surface.mutedForeground})`, theme.metadata.variant);
  return mixed ? colorHex(mixed) : undefined;
}
