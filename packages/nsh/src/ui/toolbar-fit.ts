import { effect, signal, untracked } from "nsh";

export function toolbarFit(steps: number, content: () => string) {
  const step = signal(0);
  let available = 0;
  effect(() => {
    content();
    step.set(0);
  });
  return {
    step,
    isLast: () => step() >= steps,
    onAvailable: (width: number) => {
      const grew = width > available + 1;
      available = width;
      if (grew) step.set(0);
    },
    onContent: (width: number) => {
      if (available > 0 && width > available + 1 && untracked(step) < steps) step.update((current) => current + 1);
    },
  };
}
