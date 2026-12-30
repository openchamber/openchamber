const BROWSER_GRACE_MOVES = 2;
const BROWSER_GRACE_TRAVEL = 16;

export const createTouchPan = (scroller: HTMLElement) => {
  let active = false;
  let engaged = false;
  let moves = 0;
  let originX = 0;
  let originY = 0;
  let x = 0;
  let y = 0;
  let left = 0;
  let top = 0;

  return {
    begin: (event: TouchEvent) => {
      if (event.touches.length !== 1) return;
      const { clientX, clientY } = event.touches[0];
      active = true;
      engaged = false;
      moves = 0;
      originX = x = clientX;
      originY = y = clientY;
      left = scroller.scrollLeft;
      top = scroller.scrollTop;
    },
    move: (event: TouchEvent) => {
      if (!active) return;
      if (event.touches.length !== 1 || scroller.scrollLeft !== left || scroller.scrollTop !== top) {
        active = false;
        return;
      }
      const { clientX, clientY } = event.touches[0];
      if (!engaged) {
        moves += 1;
        if (moves < BROWSER_GRACE_MOVES || Math.hypot(clientX - originX, clientY - originY) < BROWSER_GRACE_TRAVEL) return;
        engaged = true;
      }
      if (event.cancelable) event.preventDefault();
      scroller.scrollLeft -= clientX - x;
      scroller.scrollTop -= clientY - y;
      x = clientX;
      y = clientY;
      left = scroller.scrollLeft;
      top = scroller.scrollTop;
    },
    end: () => {
      active = false;
    },
  };
};
