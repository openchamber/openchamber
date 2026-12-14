import { useLayoutEffect } from "react";
import type { RefObject } from "react";
import type { ViewRef } from "nsh";

type FocusedView = { view: ViewRef; isFocused: () => boolean };

export function useKeepFocusedElementInView(ref: RefObject<FocusedView | null>, enabled: boolean): void {
  useLayoutEffect(() => {
    const target = ref.current;
    if (enabled && target?.isFocused()) {
      target.view.reveal({ vertical: "nearest", horizontal: "nearest", animated: false });
    }
  }, [ref, enabled]);
}
