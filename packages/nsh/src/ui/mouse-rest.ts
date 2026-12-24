import type { MouseEvent } from "nsh";

function sameModifiers(a: MouseEvent, b: MouseEvent): boolean {
  const [x, y] = [a.modifiers, b.modifiers];
  return x.control === y.control && x.alt === y.alt && x.shift === y.shift && x.platform === y.platform && x.altGraph === y.altGraph;
}

export function mouseRest(delay: number, show: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let last: MouseEvent | undefined;
  let dismissed = false;
  const stop = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  return {
    stop,
    dismiss: () => {
      stop();
      dismissed = true;
    },
    events: {
      onMouseEnter: (event: MouseEvent) => {
        last = event;
        dismissed = false;
      },
      onMouseMove: (event: MouseEvent) => {
        const before = last;
        last = event;
        if (dismissed || !before) return;
        const x = event.pagePosition.x - before.pagePosition.x;
        const y = event.pagePosition.y - before.pagePosition.y;
        const modifierKeyOnly = x === 0 && y === 0 && !sameModifiers(event, before);
        const driftWhileWaiting = timer !== undefined && x * x + y * y < 2;
        if (modifierKeyOnly || driftWhileWaiting) return;
        clearTimeout(timer);
        timer = setTimeout(() => {
          timer = undefined;
          show();
        }, delay);
      },
      onMouseLeave: () => {
        stop();
        last = undefined;
      },
    },
  };
}
