export const SIDEBAR_COLUMN = { width: 240, defaultWidth: 260, minWidth: 180, maxWidth: 360, minContentWidth: 200 };
export const SIDEBAR_ROW_WIDTH = 600;

export const sidebarColumnStates = [
  { id: "column-ltr", rtl: false },
  { id: "column-rtl", rtl: true },
];

export function clampSidebarWidth(width: number): number {
  return Math.min(SIDEBAR_COLUMN.maxWidth, Math.max(SIDEBAR_COLUMN.minWidth, Math.round(width)));
}
