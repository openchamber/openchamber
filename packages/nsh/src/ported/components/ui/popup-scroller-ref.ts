import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { Ref } from "react";
import type { ScrollRef } from "nsh";

function attachRef<T>(ref: NonNullable<Ref<T>>, node: T) {
  if ("current" in ref) {
    ref.current = node;
    return () => { ref.current = null; };
  }
  return ref(node) ?? (() => { ref(null); });
}

export function usePopupScrollerRef<T extends ScrollRef>(ref: Ref<T> | undefined) {
  const [popup, setPopup] = useState<T | null>(null);
  const detachRef = useRef<(() => void) | undefined>(undefined);

  useLayoutEffect(() => () => detachRef.current?.(), []);

  const setPopupRef = useCallback((node: T | null) => {
    detachRef.current?.();
    setPopup(node);
    if (!ref || !node) return;
    const detach = attachRef(ref, node);
    const cleanup = () => {
      if (detachRef.current !== cleanup) return;
      detachRef.current = undefined;
      detach();
      setPopup((current) => current === node ? null : current);
    };
    detachRef.current = cleanup;
    return cleanup;
  }, [ref]);

  return [popup, setPopupRef] as const;
}
