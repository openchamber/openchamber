import type { Theme } from "@/types/theme";

export function mergeThemeLibrary(custom: Theme[], builtIn: Theme[]): Theme[] {
  const seen = new Set<string>();
  return [...custom, ...builtIn].filter(({ metadata: { id } }) => {
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}
