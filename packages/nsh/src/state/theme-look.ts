import type { Theme } from "@/types/theme";

export function hasUnsupportedThemeLook(theme: Theme): boolean {
  return (theme.corners !== undefined && theme.corners !== 1)
    || Object.values(theme.config?.transitions ?? {}).some(Boolean)
    || Object.values(theme.parts ?? {}).some(Boolean)
    || Object.values(theme.states ?? {}).some((group) => Object.values(group ?? {}).some(Boolean))
    || Boolean(theme.fontFiles?.ui || theme.fontFiles?.code);
}
