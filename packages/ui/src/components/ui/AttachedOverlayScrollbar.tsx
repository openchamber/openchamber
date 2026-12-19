import React from "react";
import { OverlayScrollbar, type OverlayScrollbarProps } from "./OverlayScrollbar";

type AttachedOverlayScrollbarProps = Omit<OverlayScrollbarProps, "containerRef"> & {
  scroller: HTMLElement | null;
};

export function AttachedOverlayScrollbar({ scroller, ...props }: AttachedOverlayScrollbarProps) {
  const containerRef = React.useMemo(() => ({ current: scroller }), [scroller]);

  React.useLayoutEffect(() => {
    if (!scroller) return;
    scroller.classList.add("overlay-scrollbar-target");
    return () => scroller.classList.remove("overlay-scrollbar-target");
  }, [scroller]);

  return <OverlayScrollbar containerRef={containerRef} {...props} />;
}

export function PopupOverlayScrollbar({ scroller, ...props }: AttachedOverlayScrollbarProps) {
  const frameRef = React.useRef<HTMLDivElement>(null);

  React.useLayoutEffect(() => {
    const frame = frameRef.current;
    if (!scroller || !frame) return;
    const follow = () => {
      const top = `${scroller.offsetTop}px`;
      const left = `${scroller.offsetLeft}px`;
      const width = `${scroller.offsetWidth}px`;
      const height = `${scroller.offsetHeight}px`;
      if (frame.style.top !== top) frame.style.top = top;
      if (frame.style.left !== left) frame.style.left = left;
      if (frame.style.width !== width) frame.style.width = width;
      if (frame.style.height !== height) frame.style.height = height;
    };
    const observer = globalThis.ResizeObserver ? new ResizeObserver(follow) : null;
    if (observer) {
      const offsetParent = scroller.offsetParent;
      observer.observe(scroller);
      if (offsetParent) observer.observe(offsetParent);
    } else {
      follow();
    }
    return () => observer?.disconnect();
  }, [scroller]);

  return (
    <div ref={frameRef} aria-hidden="true" className="pointer-events-none absolute">
      <AttachedOverlayScrollbar scroller={scroller} {...props} />
    </div>
  );
}
