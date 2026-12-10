export type DropdownNavigationKey = "down" | "up";

export const DROPDOWN_NAVIGATION_KEYS = {
  "ctrl+n": "down",
  "ctrl+p": "up",
} as const satisfies Record<string, DropdownNavigationKey>;

export type NavigableItem = {
  level: number;
  disabled: () => boolean;
};

export function nextNavigableItem<T extends NavigableItem>(
  items: readonly T[],
  current: T | null,
  key: DropdownNavigationKey,
  level: number,
): T | null {
  const candidates = items.filter((item) => item.level === (current?.level ?? level));
  const enabled = candidates.filter((item) => !item.disabled());
  if (enabled.length === 0) return null;
  const forward = key === "down";
  const at = current ? candidates.indexOf(current) : -1;
  if (at < 0) return forward ? enabled[0] : enabled[enabled.length - 1];
  for (let step = 1; step <= candidates.length; step++) {
    const index = (at + (forward ? step : -step) + candidates.length) % candidates.length;
    const item = candidates[index];
    if (!item.disabled()) return item;
  }
  return null;
}
