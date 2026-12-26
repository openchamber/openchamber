import { resolveFollowStop } from "@/components/chat/lib/scroll/followScroll";

const AT_END_BAND = 40;
const REPLY_START_GAP = 16;
const SEND_FOLLOW_WINDOW_MS = 2000;
const TURN_END_FOLLOW_WINDOW_MS = 1000;
const END_CHECKS_MS = [150, 400, 800];
const NESTED_WHEEL_CHECK_MS = 120;
const END_JUMP_REPORT_MS = 1000;
const SHORT_ENTRY_SCROLL = 240;
const STOP_APPROACH = 96;
const READS_PER_GROWTH = 3;
const WHEEL_CHECK_READS = 3;
const SHRINK_CLAMP_MS = 250;
const KEPT_END_CHECK_MS = 250;
const RELAID_CLAMP_MS = 1000;
const SETTLED_ROW_CHECK_MS = 250;
const NEW_ROW_SHIFT_MS = 500;
const STOP_SETTLE_MS = 1000;
export const ROW_ESTIMATE = 96;

export type ReplyBox = { key: string; top: number; bottom: number };
export type EndGeometry = {
  scroll: number;
  end: number;
  viewport: number;
  footer: number;
  hiddenBelow: number;
  reply: ReplyBox | null;
};
export type FollowedScroll = { offset: number; content: number; viewport: number };

export type EndFollowOptions = {
  read: (replyKey: string | null) => Promise<EndGeometry | null>;
  scrollTo: (offset: number) => void;
  scrollToEnd: () => void;
  keepEnd: (keep: boolean) => void;
  streamingReply: () => string | null;
  running: () => boolean;
  onAtEndChange: (atEnd: boolean) => void;
  following?: boolean;
  pinned?: boolean;
  nextFrame?: (run: (time: number) => void) => () => void;
  now?: () => number;
  after?: (ms: number, run: () => void) => () => void;
};

export const browserFrame = (run: (time: number) => void) => {
  const frame = requestAnimationFrame(run);
  return () => cancelAnimationFrame(frame);
};

const timeout = (ms: number, run: () => void) => {
  const timer = setTimeout(run, ms);
  return () => clearTimeout(timer);
};

export function createEndFollow(options: EndFollowOptions) {
  const nextFrame = options.nextFrame ?? browserFrame;
  const now = options.now ?? (() => performance.now());
  const after = options.after ?? timeout;
  let following = options.following ?? true;
  let keeping = following;
  let atEnd = true;
  let generation = 0;
  let stoppedAt: number | null = null;
  let expanded: { generation: number; grew: boolean } | null = null;
  let stoppable = new Map<string, boolean>();
  let lastReply: string | null = null;
  let entering = true;
  let replyMayBeUnderWay = false;
  let sendUntil = 0;
  let turnEndUntil = 0;
  let wasRunning = false;
  let position = 0;
  let reportedOffset = 0;
  let readsLeft = 0;
  let contentLength = 0;
  let clampUntil = 0;
  let approach: { end: number; furthest: number } | null = null;
  let endJumpUntil = 0;
  let endUnsureUntil = 0;
  let newRowShift = { until: 0, most: 0 };
  let disposed = false;
  let room: { key: string | null; left: number } | null = null;
  let keptCheck: (() => void) | null = null;
  let settledCheck: (() => void) | null = null;
  let grown = 0;
  let grownAtPosition = 0;
  let unmeasuredGrowth = 0;
  let followFrame: (() => void) | null = null;
  let offerFrame: (() => void) | null = null;
  let timers: (() => void)[] = [];

  const turnRunning = () => options.running() || now() < sendUntil;
  const live = () => options.pinned !== true && (turnRunning() || now() < turnEndUntil);
  const reportAtEnd = (next: boolean) => {
    if (next === atEnd) return;
    atEnd = next;
    options.onAtEndChange(next);
  };
  const keepEnd = (next: boolean) => {
    approach = null;
    room = null;
    if (next === keeping) return;
    keeping = next;
    options.keepEnd(next);
  };
  const place = (offset: number, growth = grown) => {
    position = offset;
    grownAtPosition = growth;
  };
  const write = (offset: number) => {
    place(offset);
    options.scrollTo(offset);
  };
  const jumpToEnd = () => {
    endJumpUntil = now() + END_JUMP_REPORT_MS;
    options.scrollToEnd();
  };
  const forgetTimers = () => {
    for (const cancel of timers) cancel();
    timers = [];
  };
  const later = (ms: number, run: () => void) => { timers.push(after(ms, run)); };
  const read = async (replyKey: string | null): Promise<EndGeometry | null> => {
    const asked = generation;
    const grownBefore = grown;
    const geometry = await options.read(replyKey);
    if (!geometry || disposed || asked !== generation) return null;
    place(geometry.scroll, grownBefore);
    return geometry;
  };

  const settleStop = (key: string, before: { top: number; scroll: number }, until: number) => {
    const stopped = generation;
    nextFrame(() => {
      if (disposed || following || stoppedAt !== stopped || generation !== stopped || now() > until) return;
      void read(key).then((geometry) => {
        if (!geometry?.reply || following || stoppedAt !== stopped) return;
        const { reply: { top }, scroll } = geometry;
        const movedAlone = Math.abs(top - before.top) <= 1 && Math.abs(scroll - before.scroll) > 1;
        if (movedAlone) return;
        const limit = Math.max(0, Math.min(top - REPLY_START_GAP, geometry.end));
        if (Math.abs(limit - scroll) > 1) write(limit);
        settleStop(key, { top, scroll: limit }, until);
      });
    });
  };

  const holdAtEnd = async () => {
    if (!following) return;
    const streaming = options.streamingReply();
    const grownBefore = grown;
    const unmeasuredBefore = unmeasuredGrowth;
    const geometry = await read(streaming ?? lastReply);
    if (!geometry || !following) return;
    const { reply, end, scroll } = geometry;
    lastReply = streaming;
    room = null;
    const opened = entering || replyMayBeUnderWay;
    entering = false;
    replyMayBeUnderWay = false;
    if (reply) {
      const limit = Math.max(0, reply.top - REPLY_START_GAP);
      if (!stoppable.has(reply.key)) stoppable.set(reply.key, !opened || scroll <= limit + SHORT_ENTRY_SCROLL);
      if (stoppable.get(reply.key) === true) {
        const held = resolveFollowStop(end, { limit, bottom: reply.bottom }, geometry.viewport - geometry.footer);
        if (held.hold) {
          stoppable.set(reply.key, false);
          stoppedAt = generation;
          following = false;
          keepEnd(false);
          if (Math.abs(held.target - scroll) > 1) write(held.target);
          reportAtEnd(false);
          settleStop(reply.key, { top: reply.top, scroll: held.target }, now() + STOP_SETTLE_MS);
          return;
        }
        if (limit - end < STOP_APPROACH) {
          keepEnd(false);
          approach = { end, furthest: end <= limit ? limit : Infinity };
          if (end - scroll > 1) write(end);
          readsLeft -= 1;
          if (readsLeft > 0) follow();
          return;
        }
      }
    }
    keepEnd(true);
    if (end - scroll > 1) options.scrollToEnd();
    if (!reply && streaming !== null) return;
    const stops = reply !== null && stoppable.get(reply.key) === true;
    const left = stops ? Math.max(0, reply.top - REPLY_START_GAP) - end - STOP_APPROACH - (grown - grownBefore) : Infinity;
    if (stops && (left < 0 || unmeasuredGrowth !== unmeasuredBefore)) follow();
    else room = { key: reply?.key ?? null, left };
  };
  const follow = () => {
    followFrame ??= nextFrame(() => {
      followFrame = null;
      void holdAtEnd();
    });
  };

  const forgetKeptCheck = () => {
    keptCheck?.();
    keptCheck = null;
  };
  const forgetSettledCheck = () => {
    settledCheck?.();
    settledCheck = null;
  };
  const checkSettledRow = () => {
    settledCheck ??= after(SETTLED_ROW_CHECK_MS, () => {
      settledCheck = null;
      void read(null).then((geometry) => {
        if (!geometry || !following || geometry.scroll - geometry.end <= 1) return;
        if (keeping) options.scrollToEnd();
        else write(geometry.end);
      });
    });
  };
  const engineKeepsEnd = (by: number) => {
    if (!keeping || !room || room.key !== options.streamingReply() || now() < clampUntil) return false;
    if (room.left === Infinity) return true;
    room.left -= by;
    return by > 0 && room.left > 0;
  };
  const followGrowth = (by: number) => {
    if (!engineKeepsEnd(by)) {
      follow();
      return;
    }
    keptCheck ??= after(KEPT_END_CHECK_MS, () => {
      keptCheck = null;
      if (following) follow();
    });
  };

  const passStop = () => {
    const reply = options.streamingReply() ?? lastReply;
    if (reply !== null) stoppable.set(reply, false);
  };
  const resume = (stopsAtReply = false) => {
    following = true;
    stoppedAt = null;
    expanded = null;
    if (stopsAtReply) {
      entering = false;
      lastReply = null;
      stoppable.clear();
    } else {
      passStop();
    }
    keepEnd(true);
    reportAtEnd(true);
  };
  const arrive = () => {
    if (turnRunning() && stoppedAt === generation) return;
    resume();
    if (live()) follow();
  };

  const arriveIfStillAtEnd = (reported: number) => {
    const asked = generation;
    nextFrame(() => void read(null).then((geometry) => {
      if (geometry && asked === generation && !following && (geometry.end - geometry.scroll <= 1 || geometry.scroll >= reported - 1)) arrive();
    }));
  };

  const offerEnd = () => {
    offerFrame ??= nextFrame(() => {
      offerFrame = null;
      void read(null).then((geometry) => {
        if (!geometry || following) return;
        const below = geometry.end - geometry.scroll;
        if (expanded?.generation === generation) {
          if (below > 1) expanded.grew = true;
          else if (expanded.grew) arrive();
        } else if (!atEnd && below <= 1) {
          arrive();
        }
        if (!following && geometry.hiddenBelow > AT_END_BAND) reportAtEnd(false);
      });
    });
  };

  const readBetweenGrowth = async (tries = WHEEL_CHECK_READS): Promise<{ geometry: EndGeometry; grown: number } | null> => {
    const grownBefore = grown;
    const unmeasuredBefore = unmeasuredGrowth;
    const geometry = await read(null);
    if (!geometry) return null;
    const still = grown === grownBefore && unmeasuredGrowth === unmeasuredBefore;
    return still || tries <= 1 ? { geometry, grown: grownBefore } : readBetweenGrowth(tries - 1);
  };

  const release = () => {
    generation += 1;
    following = false;
    endUnsureUntil = now() + END_JUMP_REPORT_MS;
    expanded = null;
    keepEnd(false);
    forgetTimers();
    forgetKeptCheck();
    forgetSettledCheck();
  };

  const toEnd = (stopsAtReply = false) => {
    const asked = generation;
    resume(stopsAtReply);
    forgetTimers();
    jumpToEnd();
    for (const ms of END_CHECKS_MS) later(ms, () => {
      if (!following || asked !== generation) return;
      void read(null).then((geometry) => {
        if (geometry && following && keeping && geometry.end - geometry.scroll > 1) jumpToEnd();
      });
    });
  };

  return {
    atEnd: () => atEnd,
    toEnd: () => toEnd(),
    enter(replyIsNew: boolean) {
      toEnd(replyIsNew);
      replyMayBeUnderWay = !replyIsNew;
      if (replyIsNew && live()) follow();
    },
    release,
    sent() {
      replyMayBeUnderWay = false;
      passStop();
      lastReply = null;
      sendUntil = now() + SEND_FOLLOW_WINDOW_MS;
      if (following && live()) follow();
      else toEnd();
    },
    wheel(deltaY: number) {
      if (deltaY > 0) {
        stoppedAt = null;
        endUnsureUntil = 0;
        return;
      }
      if (deltaY < 0 && stoppedAt === generation) generation += 1;
      if (deltaY === 0 || !following) return;
      const engineKept = keeping;
      const before = position + (engineKept ? Math.max(0, grown - grownAtPosition) : 0);
      const grownBefore = grown;
      const unmeasuredBefore = unmeasuredGrowth;
      release();
      const asked = generation;
      later(NESTED_WHEEL_CHECK_MS, () => void readBetweenGrowth().then((measurement) => {
        if (!measurement || asked !== generation || following) return;
        const { geometry } = measurement;
        const measured = engineKept && unmeasuredGrowth === unmeasuredBefore;
        const start = measured ? geometry.end - (measurement.grown - grownBefore) : before;
        if (live() && geometry.scroll >= start - 1) {
          resume();
          follow();
        } else if (geometry.end - geometry.scroll > AT_END_BAND) {
          reportAtEnd(false);
        }
      }));
    },
    scrolled({ offset, content, viewport }: FollowedScroll) {
      const shrunkBy = Math.max(0, contentLength - content);
      contentLength = content;
      const below = content - offset - viewport;
      const ownEndJump = now() < endJumpUntil;
      endJumpUntil = 0;
      const movedUp = reportedOffset - offset;
      reportedOffset = offset;
      place(offset);
      if (movedUp > 1 && following && below > 1) {
        const newRow = now() < newRowShift.until && below <= newRowShift.most + 1;
        if (newRow || now() < clampUntil) {
          if (keeping) options.scrollToEnd();
          else if (live()) follow();
        } else if (movedUp > shrunkBy + 1) {
          release();
        }
      }
      if (following) return;
      const staleOffsetPastEnd = below < -1 && offset > 1;
      if (staleOffsetPastEnd) return;
      if (below <= 1 && (ownEndJump || now() < endUnsureUntil)) {
        arriveIfStillAtEnd(offset);
        return;
      }
      if (below <= 1 || (below <= AT_END_BAND && !atEnd)) arrive();
      else if (below > AT_END_BAND) reportAtEnd(false);
    },
    expand() {
      if (!following) return;
      release();
      expanded = { generation, grew: false };
    },
    remeasure() {
      room = null;
      unmeasuredGrowth += 1;
    },
    grew(by = 0, sameRow = by !== 0) {
      if (sameRow) grown += by;
      else {
        unmeasuredGrowth += 1;
        const most = now() < newRowShift.until ? newRowShift.most : 0;
        newRowShift = { until: now() + NEW_ROW_SHIFT_MS, most: most + ROW_ESTIMATE };
      }
      if (by < 0) clampUntil = Math.max(clampUntil, now() + SHRINK_CLAMP_MS);
      if (following && keeping && now() < clampUntil) options.scrollToEnd();
      if (following && approach && by > 0) {
        approach.end += by;
        write(Math.min(approach.end, approach.furthest));
      }
      if (following) {
        if (!sameRow) checkSettledRow();
        readsLeft = READS_PER_GROWTH;
        if (live()) followGrowth(sameRow ? by : 0);
        else if (!keeping) {
          keepEnd(true);
          jumpToEnd();
        }
      } else if (atEnd || expanded) {
        offerEnd();
      }
    },
    relaid() {
      room = null;
      unmeasuredGrowth += 1;
      if (!following) return;
      clampUntil = now() + RELAID_CLAMP_MS;
      if (keeping) options.scrollToEnd();
      else if (live()) follow();
    },
    runningChanged() {
      const next = options.running();
      if (next === wasRunning) return;
      wasRunning = next;
      if (next) {
        entering = false;
        return;
      }
      turnEndUntil = now() + TURN_END_FOLLOW_WINDOW_MS;
      if (!following && stoppedAt === generation) nextFrame(() => void read(null).then((geometry) => {
        if (geometry && !following && geometry.end - geometry.scroll <= AT_END_BAND) arrive();
      }));
    },
    reset(startAtEnd: boolean) {
      release();
      following = startAtEnd;
      stoppable = new Map();
      lastReply = null;
      entering = true;
      replyMayBeUnderWay = false;
      reportedOffset = 0;
      stoppedAt = null;
      sendUntil = 0;
      turnEndUntil = 0;
      wasRunning = options.running();
      keepEnd(startAtEnd);
      reportAtEnd(true);
    },
    dispose() {
      disposed = true;
      release();
      followFrame?.();
      offerFrame?.();
    },
  };
}
