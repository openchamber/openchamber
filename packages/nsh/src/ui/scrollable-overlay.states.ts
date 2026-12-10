export type ScrollState = {
  id: string;
  rows: number;
  scrollTop: number;
  shadow?: boolean;
  bands?: boolean;
};

export const scrollStates: ScrollState[] = [
  { id: "scroll-plain", rows: 12, scrollTop: 0 },
  { id: "scroll-shadow-top", rows: 12, scrollTop: 0, shadow: true },
  { id: "scroll-shadow-middle", rows: 12, scrollTop: 84, shadow: true },
  { id: "scroll-bands", rows: 12, scrollTop: 84, shadow: true, bands: true },
  { id: "scroll-short", rows: 3, scrollTop: 0, shadow: true },
];

export const SCROLL_BOX = { width: 176, height: 160 };
export const ROW_HEIGHT = 28;
