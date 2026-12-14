import { effect, signal, untracked } from "nsh";
import type { Accessor, ViewProps } from "nsh";
import { useCallback, useMemo, useState } from "react";

export type RoundedBox = {
  width: number;
  height: number;
  topLeft: number;
  topRight: number;
  bottomRight: number;
  bottomLeft: number;
};

type Radii = Partial<Omit<RoundedBox, "width" | "height">>;
type Size = Pick<RoundedBox, "width" | "height">;
type OnLayout = NonNullable<ViewProps["onLayout"]>;

const sameBox = (previous: RoundedBox | null, next: RoundedBox): boolean =>
  previous !== null && previous.width === next.width && previous.height === next.height
  && previous.topLeft === next.topLeft && previous.topRight === next.topRight
  && previous.bottomRight === next.bottomRight && previous.bottomLeft === next.bottomLeft;

export function observeRoundedBox(box: Accessor<RoundedBox | null>, onChange: (box: RoundedBox) => void): () => void {
  const watching = signal(true);
  let previous: RoundedBox | null = null;
  effect(() => {
    if (!watching()) return;
    const next = box();
    if (!next || sameBox(previous, next)) return;
    previous = next;
    untracked(() => onChange(next));
  });
  return () => watching.set(false);
}

export function useRoundedBox({ topLeft = 0, topRight = 0, bottomRight = 0, bottomLeft = 0 }: Radii = {}): [OnLayout, RoundedBox | null] {
  const [size, setSize] = useState<Size | null>(null);
  const onLayout = useCallback<OnLayout>(({ bounds }) => {
    const { width, height } = bounds.size;
    setSize((previous) => previous?.width === width && previous.height === height ? previous : { width, height });
  }, []);
  return useMemo(() => [onLayout, size ? { ...size, topLeft, topRight, bottomRight, bottomLeft } : null],
    [onLayout, size, topLeft, topRight, bottomRight, bottomLeft]);
}
