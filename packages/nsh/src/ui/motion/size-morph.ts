import type { ViewRef } from "nsh";
import { useLayoutEffect } from "react";

type MorphRef = { readonly current: ViewRef | null };

const LAYOUT_MORPH = { type: "spring", springDamping: 1, duration: 294 } as const;

function useSizeMorph(ref: MorphRef): void {
  useLayoutEffect(() => {
    ref.current?.animateLayout(LAYOUT_MORPH);
  });
}

export const useWidthMorph = (ref: MorphRef): void => useSizeMorph(ref);

export const useHeightMorph = (ref: MorphRef): void => useSizeMorph(ref);

export const useFieldHeightMorph = (ref: MorphRef): void => useSizeMorph(ref);
