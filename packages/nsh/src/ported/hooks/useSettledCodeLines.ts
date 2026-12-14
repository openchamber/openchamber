export function useSettledCodeLines<Line>(lines: readonly Line[]) {
  return { of: lines, key: "index" as const };
}
