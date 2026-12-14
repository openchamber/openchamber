import { useMemo, useState } from "react";
import type { ListRef, ScrollEvent } from "nsh";

const AT_END_PX = 2;

export type BtwTranscriptList = {
  scroller: Pick<ListRef, "scrollToEnd">;
  readScroll: () => Pick<ScrollEvent, "offset" | "contentSize" | "size">;
  releaseEnd?: () => void;
  resumeEnd?: () => void;
};

type ScrollPosition = ReturnType<BtwTranscriptList["readScroll"]>;

function atEnd({ offset, contentSize, size }: ScrollPosition): boolean {
  return contentSize.height - offset.y - size.height <= AT_END_PX;
}

export function createBtwTranscriptFollow(onReleased: (released: boolean) => void) {
  let list: BtwTranscriptList | null = null;
  let following = true;
  let lastTop = 0;

  const setFollowing = (next: boolean) => {
    if (following === next) return;
    following = next;
    if (next) list?.resumeEnd?.();
    else list?.releaseEnd?.();
    onReleased(!next);
  };

  const follow = () => {
    if (following && list && !atEnd(list.readScroll())) {
      list.scroller.scrollToEnd({ animated: false });
      lastTop = list.readScroll().offset.y;
    }
  };

  return {
    registerList(next: BtwTranscriptList | null) {
      list = next;
      lastTop = next?.readScroll().offset.y ?? 0;
      if (!following) next?.releaseEnd?.();
      follow();
    },
    onTimelineDataChange: follow,
    onScroll(position: ScrollPosition) {
      if (!list) return;
      const top = position.offset.y;
      if (atEnd(position)) setFollowing(true);
      else if (top < lastTop - 0.5) setFollowing(false);
      lastTop = top;
    },
    onRowExpand() {
      if (!list) return;
      const { contentSize, size } = list.readScroll();
      if (contentSize.height > size.height + AT_END_PX) setFollowing(false);
    },
  };
}

export function useBtwTranscriptFollow() {
  const [scroller, setScroller] = useState<BtwTranscriptList["scroller"] | null>(null);
  const [endPinningReleased, setReleased] = useState(false);
  const actions = useMemo(() => {
    const controller = createBtwTranscriptFollow(setReleased);
    return {
      ...controller,
      registerList(list: BtwTranscriptList | null) {
        setScroller(list?.scroller ?? null);
        controller.registerList(list);
      },
    };
  }, []);

  return { scroller, endPinningReleased, ...actions };
}
