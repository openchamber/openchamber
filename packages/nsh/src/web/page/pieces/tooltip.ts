import { defineCss } from "../base-css";
import { defineTooltip, type Trigger } from "../components/tooltip";
import type { PagePiece } from "../piece";
import type { Value } from "../dom";
import { overlays } from "./popover";

declare module "../dom" {
  interface PageFacts {
    tooltip?: Value;
    hint?: Trigger;
  }
  interface PageDocument {
    hasFocus(): boolean;
  }
}

defineCss(".pg-hint>.pg-box{pointer-events:none;}");

export const tooltip: PagePiece = (kit) => defineTooltip({ ...kit, overlays });
