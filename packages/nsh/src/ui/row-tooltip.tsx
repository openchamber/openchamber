import { signal } from "nsh";
import type { Accessor, JSX } from "nsh";

import { TooltipContent } from "./tooltip";

const LONG_PRESS_CLOSE_MS = 1600;

export type RowTooltipOptions = {
  side?: "top" | "bottom";
  sideOffset?: number;
  open?: boolean;
  class?: string;
  testID?: string;
};

export const INSTANT_TOOLTIP: RowTooltipOptions = { class: "transition-none" };

export function rowTooltip(label: JSX.Element | null | undefined, options: RowTooltipOptions = {}): JSX.Element | undefined {
  if (label === null || label === undefined || label === "") return undefined;
  return (
    <TooltipContent
      testID={options.testID}
      side={options.side ?? "top"}
      sideOffset={options.sideOffset ?? 6}
      open={options.open}
      class={options.class}
    >
      {label}
    </TooltipContent>
  );
}

export type LongPressTooltip = {
  open: Accessor<true | undefined>;
  onLongPress: () => void;
};

export function longPressTooltip(): LongPressTooltip {
  const shown = signal(false);
  let timer: number | undefined;
  return {
    open: () => (shown() ? true : undefined),
    onLongPress: () => {
      shown.set(true);
      if (timer !== undefined) clearTimeout(timer);
      timer = setTimeout(() => shown.set(false), LONG_PRESS_CLOSE_MS);
    },
  };
}
