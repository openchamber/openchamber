export type RowTooltipState = {
  id: string;
  glyph: string;
  label: string | null;
  side: "top" | "bottom";
  open: boolean;
};

export const rowTooltipStates: RowTooltipState[] = [
  { id: "row-pin", glyph: "P", label: "Pin it", side: "top", open: true },
  { id: "row-send", glyph: "S", label: "Send it", side: "top", open: false },
  { id: "row-copy", glyph: "C", label: "Copy code", side: "bottom", open: true },
  { id: "row-plain", glyph: "-", label: null, side: "top", open: false },
];

export const ROW_CONTROL = { width: 28, height: 28 };
