const STILL_FRAMES = 3;

/**
 * Chromium paints each step of a smooth scroll one frame before its scroll event.
 * While the scroller moves, this sends the event in the frame that paints the step.
 */
export const reportScrollBeforePaint = (scroller: HTMLElement): (() => void) => {
  let frame = 0;
  let stillFrames = 0;
  let reportedTop = scroller.scrollTop;
  const check = () => {
    stillFrames += 1;
    if (scroller.scrollTop !== reportedTop) scroller.dispatchEvent(new Event('scroll'));
    frame = stillFrames < STILL_FRAMES ? requestAnimationFrame(check) : 0;
  };
  const onScroll = () => {
    reportedTop = scroller.scrollTop;
    stillFrames = 0;
    if (frame === 0) frame = requestAnimationFrame(check);
  };
  scroller.addEventListener('scroll', onScroll, { passive: true });
  return () => {
    scroller.removeEventListener('scroll', onScroll);
    cancelAnimationFrame(frame);
  };
};
