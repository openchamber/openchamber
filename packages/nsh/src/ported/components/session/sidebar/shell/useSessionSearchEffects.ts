import { useEffect } from "react";

import type { InputRef } from "nsh";

type Args = {
  enabled?: boolean;
  sessionSearchInputRef: { current: InputRef | null };
  getSessionSearchValue: () => string;
  subscribeSearchRequest: (listener: () => void) => () => void;
};

export function useSessionSearchEffects({
  enabled = true,
  sessionSearchInputRef,
  getSessionSearchValue,
  subscribeSearchRequest,
}: Args): void {
  useEffect(() => {
    if (!enabled) return;
    return subscribeSearchRequest(() => {
      const input = sessionSearchInputRef.current;
      if (!input) return;
      input.focus();
      input.setSelection(0, getSessionSearchValue().length);
    });
  }, [enabled, sessionSearchInputRef, getSessionSearchValue, subscribeSearchRequest]);
}
