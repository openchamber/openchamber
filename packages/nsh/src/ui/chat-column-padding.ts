import { windowSize } from "nsh";

import { rem } from "./root-size";

export const chatColumnPadding = (width: number) => windowSize().width >= 1024
  ? Math.min(rem(1.5), Math.max(rem(1), width * 0.03))
  : Math.min(rem(1), Math.max(rem(0.75), windowSize().width * 0.025));
