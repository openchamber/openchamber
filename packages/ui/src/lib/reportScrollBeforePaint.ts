const STILL_FRAMES = 3;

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
