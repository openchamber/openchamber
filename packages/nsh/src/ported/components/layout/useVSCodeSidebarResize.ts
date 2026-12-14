import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { GestureResponderEvent, ViewRef } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { direction } from "../../../lib/i18n";

const MIN_WIDTH = 196;
const MAX_WIDTH = 520;
const clampWidth = (width: number) => Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, width));
type Pointer = Pick<GestureResponderEvent, "identifier" | "pageX">;
type Drag = { identifier: number; x: number; width: number; preview: number };

export function useVSCodeSidebarResize(shown = true) {
  const storedWidth = useUIStore((state) => state.sidebarWidth);
  const setStoredWidth = useUIStore((state) => state.setSidebarWidth);
  const [draft, setDraft] = useState<number | null>(null);
  const width = clampWidth(draft ?? storedWidth);
  const drag = useRef<Drag | null>(null);

  const save = useCallback(() => {
    const active = drag.current;
    drag.current = null;
    if (active && active.preview !== useUIStore.getState().sidebarWidth) {
      setStoredWidth(active.preview);
    }
  }, [setStoredWidth]);
  const finish = useCallback(() => {
    if (!drag.current) return;
    save();
    setDraft(null);
  }, [save]);
  useLayoutEffect(() => {
    if (!shown) finish();
  }, [finish, shown]);
  useLayoutEffect(() => save, [save]);

  const handleRef = useCallback((node: ViewRef | null) => {
    if (node === null) finish();
  }, [finish]);
  const onPointerDown = useCallback((event: Pointer) => {
    if (drag.current) return false;
    drag.current = { identifier: event.identifier, x: event.pageX, width, preview: width };
    setDraft(width);
    return true;
  }, [width]);
  const onPointerMove = useCallback((event: Pointer) => {
    const active = drag.current;
    if (!active || active.identifier !== event.identifier) return;
    const sign = direction() === "rtl" ? -1 : 1;
    const next = clampWidth(active.width + (event.pageX - active.x) * sign);
    if (next === active.preview) return;
    active.preview = next;
    setDraft(next);
  }, []);
  const onPointerEnd = useCallback((event: Pick<Pointer, "identifier">) => {
    if (drag.current?.identifier === event.identifier) finish();
  }, [finish]);

  return { width, isResizing: draft !== null, handleRef, onPointerDown, onPointerMove, onPointerEnd };
}
