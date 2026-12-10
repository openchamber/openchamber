export type ToolScrollableShadow = "none" | "top" | "bottom" | "both";

export type ToolScrollableExpect = {
  scrollTop: number;
  following: boolean;
};

export type ToolScrollableStep =
  | { do: "output"; rows: number; streaming: boolean; expect: ToolScrollableExpect }
  | { do: "scroll"; to: number | "end"; expect: ToolScrollableExpect }
  | { do: "wheel"; deltaY: number; expect: ToolScrollableExpect };

export type ToolScrollableState = {
  id: string;
  maxHeight: ToolScrollableMaxHeight;
  rows: number;
  streaming?: boolean;
  wideRow?: boolean;
  disableHorizontal?: boolean;
  scrollTop?: number;
  steps?: readonly ToolScrollableStep[];
  final: {
    height: number;
    scrollTop: number;
    shadow: ToolScrollableShadow;
    firstVisibleRow: number;
    visibleRows: number;
  };
};

export type ToolScrollableMaxHeight = "max-h-60" | "max-h-[40vh]" | "max-h-[46vh]" | "max-h-[50vh]" | "max-h-[60vh]";

export const TOOL_SCROLLABLE_VIEWPORT = { width: 1280, height: 800 };

export const TOOL_SCROLLABLE_MAX_HEIGHT = {
  "max-h-60": 240,
  "max-h-[40vh]": 320,
  "max-h-[46vh]": 368,
  "max-h-[50vh]": 400,
  "max-h-[60vh]": 480,
} satisfies Record<ToolScrollableMaxHeight, number>;

export const TOOL_SCROLLABLE_ROW_HEIGHT = 20;
export const TOOL_SCROLLABLE_CELL_WIDTH = 140;
export const TOOL_SCROLLABLE_SHADOW_SIZE = 24;
export const TOOL_SCROLLABLE_SETTLE_MS = 1400;

export const toolScrollableRowText = (row: number) => `Line ${row + 1}`;
export const TOOL_SCROLLABLE_WIDE_TEXT = "$ bun test --filter tool-scrollable-section --reporter=verbose --timeout=60000";

const following = (scrollTop: number): ToolScrollableExpect => ({ scrollTop, following: true });
const released = (scrollTop: number): ToolScrollableExpect => ({ scrollTop, following: false });
const grow = (rows: number, scrollTop: number): ToolScrollableStep => ({
  do: "output",
  rows,
  streaming: true,
  expect: following(scrollTop),
});

export const toolScrollableSizeStates: readonly ToolScrollableState[] = [
  { id: "tss-short", maxHeight: "max-h-[60vh]", rows: 5, final: { height: 100, scrollTop: 0, shadow: "none", firstVisibleRow: 0, visibleRows: 5 } },
  { id: "tss-max-h-60", maxHeight: "max-h-60", rows: 40, final: { height: 240, scrollTop: 0, shadow: "bottom", firstVisibleRow: 0, visibleRows: 12 } },
  { id: "tss-40vh", maxHeight: "max-h-[40vh]", rows: 40, final: { height: 320, scrollTop: 0, shadow: "bottom", firstVisibleRow: 0, visibleRows: 16 } },
  { id: "tss-46vh", maxHeight: "max-h-[46vh]", rows: 40, final: { height: 368, scrollTop: 0, shadow: "bottom", firstVisibleRow: 0, visibleRows: 19 } },
  { id: "tss-50vh", maxHeight: "max-h-[50vh]", rows: 40, final: { height: 400, scrollTop: 0, shadow: "bottom", firstVisibleRow: 0, visibleRows: 20 } },
  { id: "tss-60vh", maxHeight: "max-h-[60vh]", rows: 40, final: { height: 480, scrollTop: 0, shadow: "bottom", firstVisibleRow: 0, visibleRows: 24 } },
  { id: "tss-wide", maxHeight: "max-h-60", rows: 40, wideRow: true, final: { height: 240, scrollTop: 0, shadow: "bottom", firstVisibleRow: 0, visibleRows: 12 } },
  {
    id: "tss-wide-no-horizontal",
    maxHeight: "max-h-60",
    rows: 40,
    wideRow: true,
    disableHorizontal: true,
    final: { height: 240, scrollTop: 0, shadow: "bottom", firstVisibleRow: 0, visibleRows: 12 },
  },
];

export const toolScrollableFollowStates: readonly ToolScrollableState[] = [
  {
    id: "tss-shadow-middle",
    maxHeight: "max-h-60",
    rows: 40,
    scrollTop: 200,
    final: { height: 240, scrollTop: 200, shadow: "both", firstVisibleRow: 10, visibleRows: 12 },
  },
  {
    id: "tss-shadow-end",
    maxHeight: "max-h-60",
    rows: 40,
    scrollTop: 560,
    final: { height: 240, scrollTop: 560, shadow: "top", firstVisibleRow: 28, visibleRows: 12 },
  },
  {
    id: "tss-follow-grow",
    maxHeight: "max-h-60",
    rows: 8,
    streaming: true,
    steps: [grow(20, 160), grow(30, 360), grow(40, 560)],
    final: { height: 240, scrollTop: 560, shadow: "top", firstVisibleRow: 28, visibleRows: 12 },
  },
  {
    id: "tss-follow-scroll-up",
    maxHeight: "max-h-60",
    rows: 8,
    streaming: true,
    steps: [
      grow(30, 360),
      { do: "scroll", to: 120, expect: released(120) },
      { do: "output", rows: 40, streaming: true, expect: released(120) },
    ],
    final: { height: 240, scrollTop: 120, shadow: "both", firstVisibleRow: 6, visibleRows: 12 },
  },
  {
    id: "tss-follow-wheel-up",
    maxHeight: "max-h-60",
    rows: 8,
    streaming: true,
    steps: [
      grow(30, 360),
      { do: "wheel", deltaY: -80, expect: released(360) },
      { do: "output", rows: 40, streaming: true, expect: released(360) },
    ],
    final: { height: 240, scrollTop: 360, shadow: "both", firstVisibleRow: 18, visibleRows: 12 },
  },
  {
    id: "tss-follow-return",
    maxHeight: "max-h-60",
    rows: 8,
    streaming: true,
    steps: [
      grow(30, 360),
      { do: "scroll", to: 120, expect: released(120) },
      { do: "scroll", to: "end", expect: following(360) },
      grow(40, 560),
    ],
    final: { height: 240, scrollTop: 560, shadow: "top", firstVisibleRow: 28, visibleRows: 12 },
  },
  {
    id: "tss-follow-shrink",
    maxHeight: "max-h-60",
    rows: 8,
    streaming: true,
    steps: [grow(40, 560), grow(16, 80), grow(25, 260)],
    final: { height: 240, scrollTop: 260, shadow: "top", firstVisibleRow: 13, visibleRows: 12 },
  },
  {
    id: "tss-follow-done",
    maxHeight: "max-h-60",
    rows: 8,
    streaming: true,
    steps: [grow(30, 360), { do: "output", rows: 40, streaming: false, expect: following(360) }],
    final: { height: 240, scrollTop: 360, shadow: "both", firstVisibleRow: 18, visibleRows: 12 },
  },
];

export const toolScrollableStates: readonly ToolScrollableState[] = [...toolScrollableSizeStates, ...toolScrollableFollowStates];
