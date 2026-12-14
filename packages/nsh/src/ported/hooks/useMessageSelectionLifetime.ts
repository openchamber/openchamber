import { keymap } from "nsh";
import { useEffect } from "react";

type EndSelection = (sessionId: string) => void;

export function useEndMessageSelectionOnLeave(
  sessionId: string | null | undefined,
  endSelection?: EndSelection,
): void {
  useEffect(() => {
    if (!sessionId || !endSelection) return;
    return () => endSelection(sessionId);
  }, [sessionId, endSelection]);
}

export function useMessageSelectionEscape(
  sessionId: string,
  endSelection?: EndSelection,
  escapeBlocked = false,
): void {
  useEffect(() => {
    if (escapeBlocked || !endSelection) return;
    return keymap.bind("escape", () => endSelection(sessionId));
  }, [sessionId, endSelection, escapeBlocked]);
}
