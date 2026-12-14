import React from "react";
import type { Bounds } from "nsh";

type OnLayout = (event: { bounds: Bounds }) => void;

export function useWidthAtLeast(enterPx: number, leavePx: number): [OnLayout, boolean] {
  const [wide, setWide] = React.useState(false);
  const lastWidth = React.useRef<number | null>(null);

  const measure = React.useCallback((width: number) => {
    setWide((previous) => width >= (previous ? leavePx : enterPx));
  }, [enterPx, leavePx]);

  const onLayout = React.useCallback<OnLayout>(({ bounds }) => {
    lastWidth.current = bounds.size.width;
    measure(bounds.size.width);
  }, [measure]);

  React.useLayoutEffect(() => {
    if (lastWidth.current !== null) measure(lastWidth.current);
  }, [measure]);

  return [onLayout, wide];
}
