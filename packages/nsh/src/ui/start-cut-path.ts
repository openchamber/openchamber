import type { TextStyle } from "nsh";

import { direction, getInlineStartSide } from "../lib/i18n";

export const startCutPath = (): TextStyle => ({
  writingDirection: "ltr",
  textOverflow: "ellipsis-start",
  textAlign: getInlineStartSide(direction()),
});
