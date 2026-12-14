import { computeSessionTreeGuides, type SessionTreeGuide } from "@/components/session/sidebar/sessions/sessionTreeGeometry";

export type SessionTreeGuideState = {
  id: string;
  title: string;
  levels: readonly (number | null)[];
  rowIndex: number;
  slotStartPx: number;
  direction: "ltr" | "rtl";
  width: number;
  height: number;
};

export const sessionTreeGuideStates: readonly SessionTreeGuideState[] = [
  { id: "guides-none", title: "Root session", levels: [0], rowIndex: 0, slotStartPx: 6, direction: "ltr", width: 320, height: 32 },
  { id: "guides-line", title: "Running sibling", levels: [0, 1, 1, 1], rowIndex: 1, slotStartPx: 6, direction: "ltr", width: 320, height: 32 },
  { id: "guides-end", title: "Last child", levels: [0, 1, 1, 1], rowIndex: 3, slotStartPx: 6, direction: "ltr", width: 320, height: 32 },
  { id: "guides-nested", title: "Nested child", levels: [0, 1, 2, 2, 1], rowIndex: 3, slotStartPx: 6, direction: "ltr", width: 320, height: 32 },
  { id: "guides-nested-slot-8", title: "Mobile nested child", levels: [0, 1, 2, 2, 1], rowIndex: 3, slotStartPx: 8, direction: "ltr", width: 320, height: 32 },
  { id: "guides-deep", title: "Deep nested child", levels: [0, 1, 2, 3, 3, 2, 1], rowIndex: 4, slotStartPx: 6, direction: "ltr", width: 320, height: 32 },
  { id: "guides-nested-rtl", title: "RTL nested child", levels: [0, 1, 2, 2, 1], rowIndex: 3, slotStartPx: 6, direction: "rtl", width: 320, height: 32 },
];

export const sessionTreeGuidesOf = (state: SessionTreeGuideState): readonly SessionTreeGuide[] =>
  computeSessionTreeGuides(state.levels)[state.rowIndex] ?? [];

export const sessionTreeGuideRowId = (id: string): string => `${id}-row`;

export const sessionTreeGuideTitleId = (id: string): string => `${id}-title`;

export const sessionTreeGuideDisclosureId = (id: string): string => `${id}-disclosure`;

export const sessionTreeGuideSpanId = (id: string, guide: SessionTreeGuide): string =>
  `${id}-guide-${guide.level}-${guide.end ? "end" : "line"}`;
