import { useLayoutEffect, useState } from "react";
import type { RefObject } from "react";

type ToolbarSteps = {
  hasStep: (step: string) => boolean;
  subscribeStep: (step: string, listener: () => void) => () => void;
};

export function useToolbarStep(ref: RefObject<ToolbarSteps | null> | undefined, step: string, watching: boolean): boolean {
  const [taken, setTaken] = useState(false);
  useLayoutEffect(() => {
    const toolbar = ref?.current;
    if (!watching || !toolbar) return;
    const read = () => setTaken(toolbar.hasStep(step));
    const unsubscribe = toolbar.subscribeStep(step, read);
    read();
    return unsubscribe;
  }, [ref, step, watching]);
  return taken;
}
