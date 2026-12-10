export type TooltipSide = "top" | "bottom" | "left" | "right";

export type TooltipState = {
  id: string;
  label: string;
  content: string;
  side: TooltipSide;
  surface?: "label" | "card";
  arrow?: boolean;
  open: boolean;
};

export const tooltipStates: TooltipState[] = [
  { id: "tooltip-top", label: "Top", content: "Copy message", side: "top", open: true },
  { id: "tooltip-bottom", label: "Bottom", content: "Close tab", side: "bottom", open: true },
  { id: "tooltip-card", label: "Card", content: "Opens the session in a new window", side: "top", surface: "card", open: true },
  { id: "tooltip-arrow", label: "Arrow", content: "With an arrow", side: "bottom", arrow: true, open: true },
  { id: "tooltip-closed", label: "Closed", content: "Hidden until hovered", side: "top", open: false },
];

export const TOOLTIP_TRIGGER = { width: 96, height: 28 };
