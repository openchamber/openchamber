import { useCallback } from "react";
import type { RefObject } from "react";
import type { ViewRef } from "nsh";

type InputLifecycle = {
  captureFocusRestore: (page: ViewRef | null) => (() => void) | null;
  subscribeUserInput: (listener: () => void) => () => void;
};

const INPUT_TIMEOUT_MS = 12_000;
const DRAW_ERROR = "The OpenChamber window is not being drawn (minimized, on a workspace or tab that is not shown, or the screen is locked or off), so the page takes no input. browser.snapshot still reads the page.";
const TIMEOUT_ERROR = "The page did not take the input in time. Take a snapshot to see its state.";

export function usePageDrawn(
  stageRef: RefObject<ViewRef | null>,
  webviewRef: RefObject<ViewRef | null>,
  revealStage: (stage: ViewRef | null, purpose: "input") => () => void,
  waitForTwoFrames: () => Promise<boolean>,
  input: InputLifecycle,
) {
  return useCallback(async <T,>(run: (expiresAt: number) => Promise<T>): Promise<T> => {
    const expiresAt = Date.now() + INPUT_TIMEOUT_MS;
    const restoreStage = revealStage(stageRef.current, "input");
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      if (!await waitForTwoFrames()) throw new Error(DRAW_ERROR);
      const remaining = expiresAt - Date.now();
      if (remaining <= 0) throw new Error(TIMEOUT_ERROR);
      const restoreFocus = input.captureFocusRestore(webviewRef.current);
      let userActed = false;
      const unsubscribe = input.subscribeUserInput(() => { userActed = true; });
      try {
        const late = new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error(TIMEOUT_ERROR)), remaining);
        });
        return await Promise.race([run(expiresAt), late]);
      } finally {
        unsubscribe();
        if (!userActed) restoreFocus?.();
      }
    } finally {
      clearTimeout(timer);
      restoreStage();
    }
  }, [stageRef, webviewRef, revealStage, waitForTwoFrames, input]);
}
