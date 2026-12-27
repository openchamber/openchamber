import { effect, signal, untracked } from "nsh";
import type { ViewRef } from "nsh";

export function toolbarFit(steps: number, content: () => string, contentWidth?: () => Promise<number | undefined>) {
  const step = signal(0);
  const current = () => untracked(step);
  let available = 0;
  let row: ViewRef | null = null;
  let fitting = false;
  let remeasure = false;

  const fit = async () => {
    remeasure = true;
    if (fitting) return;
    fitting = true;
    try {
      while (row && available > 0 && current() < steps) {
        remeasure = false;
        const measured = current();
        const roomWhenMeasured = available;
        const width = contentWidth ? await contentWidth() : (await row.measure())?.bounds.size.width;
        if (current() !== measured) continue;
        if (width !== undefined && width > roomWhenMeasured + 1) step.set(measured + 1);
        else if (!remeasure) return;
      }
    } finally {
      fitting = false;
    }
  };

  effect(() => {
    content();
    step.set(0);
    void fit();
  });
  return {
    step,
    isLast: () => step() >= steps,
    onAvailable: (width: number) => {
      const grew = width > available + 1;
      available = width;
      if (grew) step.set(0);
      void fit();
    },
    row: (view: ViewRef | null) => {
      row = view;
      if (view) void fit();
    },
    onContent: () => { void fit(); },
  };
}
