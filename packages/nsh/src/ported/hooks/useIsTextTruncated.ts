type TextWidths = { fullWidth: number; availableWidth: number };

export function useIsTextTruncated(
  ref: { readonly current: (() => TextWidths | null) | null },
  _deps: readonly unknown[] = [],
): boolean {
  const widths = ref.current?.();
  return widths != null && widths.fullWidth > widths.availableWidth + 1;
}
