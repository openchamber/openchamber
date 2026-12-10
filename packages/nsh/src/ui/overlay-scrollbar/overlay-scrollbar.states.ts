export type OverlayScrollState = {
  id: string;
  axis: "vertical" | "horizontal";
  rows: number;
  trackStart?: number;
  width: number;
  height: number;
};

export const overlayScrollStates: OverlayScrollState[] = [
  { id: "scroll-long", axis: "vertical", rows: 40, width: 200, height: 200 },
  { id: "scroll-short", axis: "vertical", rows: 9, width: 200, height: 200 },
  { id: "scroll-reserved", axis: "vertical", rows: 40, trackStart: 32, width: 200, height: 200 },
  { id: "scroll-fits", axis: "vertical", rows: 5, width: 200, height: 200 },
  { id: "scroll-wide", axis: "horizontal", rows: 30, width: 420, height: 64 },
];

export const ROW_HEIGHT = 24;
export const COLUMN_WIDTH = 48;
