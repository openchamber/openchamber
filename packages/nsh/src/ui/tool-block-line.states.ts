type Direction = "ltr" | "rtl";

type CallbackState = {
  id: string;
  direction: Direction;
} & (
  | { kind: "line"; topOffset?: number; bottomOffset?: number }
  | { kind: "body"; text: string }
);

type DetailsState = {
  id: string;
  direction: Direction;
  kind: "details";
  initiallyOpen: boolean;
  summary: string;
  text: string;
};

export type ToolBlockLineState = CallbackState | DetailsState;

export const toolBlockLineFixtureLayout = {
  width: 280,
  padding: 16,
  gap: 12,
  lineFrameHeight: 24,
  detailsBottomOffset: 4,
};

export const toolBlockLineStates: readonly ToolBlockLineState[] = [
  { id: "line-default", kind: "line", direction: "ltr" },
  { id: "line-offset-ltr", kind: "line", direction: "ltr", topOffset: 1, bottomOffset: 4 },
  { id: "line-offset-rtl", kind: "line", direction: "rtl", topOffset: 1, bottomOffset: 4 },
  { id: "body-ltr", kind: "body", direction: "ltr", text: "Read 3 files." },
  { id: "body-rtl", kind: "body", direction: "rtl", text: "تم العثور على ملفين." },
  {
    id: "details-open",
    kind: "details",
    direction: "ltr",
    initiallyOpen: true,
    summary: "Search results",
    text: "Found 3 matches.",
  },
  {
    id: "details-closed",
    kind: "details",
    direction: "ltr",
    initiallyOpen: false,
    summary: "File changes",
    text: "Updated 2 files.",
  },
];
