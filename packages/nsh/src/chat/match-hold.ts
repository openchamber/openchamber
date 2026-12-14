import type { ListRef, ViewRef } from "nsh";

import type { PageSpan, PartMatch } from "../stores/transcript-search";
import { UNREAD_REPLY_TOP_GAP, type ListPosition } from "./open-position";

const COMPOSER_GAP = 12;
const SETTLE_FRAMES = 6;
const MAX_HOLD_FRAMES = 120;
const MAX_WAIT_FRAMES = 30;
const WITHIN = 1;

export function visibleMiddle(port: PageSpan, floorTop: number | null): number {
  const top = port.top + UNREAD_REPLY_TOP_GAP;
  const end = port.top + port.height;
  const bottom = Math.min(end, floorTop ?? end) - COMPOSER_GAP;
  return bottom > top ? (top + bottom) / 2 : port.top + port.height / 2;
}

const samePosition = (a: ListPosition | null, b: ListPosition) =>
  a !== null && a.index === b.index && Math.abs(a.offset - b.offset) <= WITHIN;

const pageSpan = (view: ViewRef): Promise<PageSpan | null> =>
  view.measure().then((at) => (at ? { top: at.pagePosition.y, height: at.bounds.size.height } : null));

export function holdMatchInMiddle(options: {
  match: PartMatch;
  list: () => ListRef | undefined;
  floor: () => ViewRef | null | undefined;
  alignRow: () => boolean;
  measureMatch: (match: PartMatch) => Promise<PageSpan | null>;
  onEnd: () => void;
}): { cancel: () => void } {
  let finished = false;
  let frame: number | undefined;
  let frames = 0;
  let settled = 0;
  let waited = 0;
  let last: ListPosition | null = null;
  const cancel = () => {
    if (finished) return;
    finished = true;
    if (frame !== undefined) cancelAnimationFrame(frame);
    options.onEnd();
  };
  const place = async () => {
    const list = options.list();
    if (!list) return false;
    const floor = options.floor();
    const [position, port, floorSpan, match] = await Promise.all([
      list.measureScrollPosition(),
      pageSpan(list),
      floor ? pageSpan(floor) : null,
      options.measureMatch(options.match),
    ]);
    if (finished) return false;
    if (!match || !position || !port) {
      last = null;
      settled = 0;
      waited += 1;
      return waited <= MAX_WAIT_FRAMES && options.alignRow();
    }
    const distance = match.top + match.height / 2 - visibleMiddle(port, floorSpan?.top ?? null);
    const near = Math.abs(distance) <= WITHIN;
    settled = near || samePosition(last, position) ? settled + 1 : 0;
    last = position;
    if (!near) list.scrollToIndex({ index: position.index, animated: false, viewPosition: 0, viewOffset: -(position.offset + distance) });
    return true;
  };
  const step = () => {
    frame = undefined;
    void place().catch(() => false).then((placed) => {
      if (finished) return;
      frames += 1;
      if (!placed || settled >= SETTLE_FRAMES || frames >= MAX_HOLD_FRAMES) cancel();
      else frame = requestAnimationFrame(step);
    });
  };
  if (options.alignRow()) frame = requestAnimationFrame(step);
  else cancel();
  return { cancel };
}
