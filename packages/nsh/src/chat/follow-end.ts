import { resolveFollowStop } from "@/components/chat/lib/scroll/followScroll";

import { createFollowGlide, resolveFollowGlideTarget } from "./follow-glide";

const AT_END_BAND = 40;
const REPLY_START_GAP = 16;
const SEND_GLIDE_WINDOW_MS = 2000;
const TURN_END_GLIDE_WINDOW_MS = 1000;
const LANDING_SNAP = 4;
const MAX_YIELD_CHECKS = 2;
const END_CHECKS_MS = [150, 400, 800];
const NESTED_WHEEL_CHECK_MS = 120;
const END_JUMP_REPORT_MS = 1000;
const REMEMBERED_WRITES = 32;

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
  streamingReply: () => string | null;
  running: () => boolean;
  reducedMotion: () => boolean;
  onAtEndChange: (atEnd: boolean) => void;
  following?: boolean;
  pinned?: boolean;
  nextFrame?: (run: (time: number) => void) => () => void;
  now?: () => number;
};

export const browserFrame = (run: (time: number) => void) => {
  const frame = requestAnimationFrame(run);
  return () => cancelAnimationFrame(frame);
};

export function createEndFollow(options: EndFollowOptions) {
  const nextFrame = options.nextFrame ?? browserFrame;
  const now = options.now ?? (() => performance.now());
  let following = options.following ?? true;
  let atEnd = true;
  let generation = 0;
  let stoppedAt: number | null = null;
  let expanded: { generation: number; grew: boolean } | null = null;
  let landing: { key: string; generation: number; aimed: number | null } | null = null;
  let stoppable = new Map<string, boolean>();
  let lastReply: string | null = null;
  let sendUntil = 0;
  let turnEndUntil = 0;
  let wasRunning = false;
  let yields = 0;
  let position = 0;
  let contentLength = 0;
  let writes: number[] = [];
  let endJumpUntil = 0;
  let gliding = false;
  let disposed = false;
  let followFrame: (() => void) | null = null;
  let offerFrame: (() => void) | null = null;
  let timers: ReturnType<typeof setTimeout>[] = [];

  const turnRunning = () => options.running() || now() < sendUntil;
  const live = () => options.pinned !== true && (turnRunning() || now() < turnEndUntil);
  const reportAtEnd = (next: boolean) => {
    if (next === atEnd) return;
    atEnd = next;
    options.onAtEndChange(next);
  };
  const write = (offset: number) => {
    position = offset;
    writes.push(offset);
    if (writes.length > REMEMBERED_WRITES) writes.shift();
    options.scrollTo(offset);
  };
  const jumpToEnd = () => {
    endJumpUntil = now() + END_JUMP_REPORT_MS;
    options.scrollToEnd();
  };
  const forgetTimers = () => {
    for (const timer of timers) clearTimeout(timer);
    timers = [];
  };
  const later = (ms: number, run: () => void) => { timers.push(setTimeout(run, ms)); };

  const glide = createFollowGlide({
    node: {
      get scrollTop() { return position; },
      set scrollTop(offset: number) { write(offset); },
    },
    nextFrame,
    now,
    shouldContinue: () => !disposed,
    onSettle: () => {
      gliding = false;
      void landed(false);
    },
    onYield: () => {
      gliding = false;
      if (landing) landing.aimed = null;
      if (yields >= MAX_YIELD_CHECKS) return;
      yields += 1;
      void landed(false);
    },
  });
  const stopGlide = () => {
    gliding = false;
    glide.stop();
  };
  const aim = (target: number, end: number) => {
    gliding = true;
    glide.aim(target, end, options.reducedMotion());
  };
  const read = async (replyKey: string | null): Promise<EndGeometry | null> => {
    const asked = generation;
    const geometry = await options.read(replyKey);
    if (!geometry || disposed || asked !== generation) return null;
    if (!gliding) position = geometry.scroll;
    return geometry;
  };

  const landed = async (fromGrowth: boolean) => {
    const pending = landing;
    const geometry = await read(pending?.key ?? null);
    if (!geometry || landing !== pending) return;
    if (pending) {
      const { reply, end, viewport, footer } = geometry;
      const target = reply && Math.max(0, reply.top - REPLY_START_GAP);
      const tall = reply !== null && target !== null && reply.bottom - target > viewport - footer;
      if (pending.generation === generation && target !== null && target < end && tall && Math.abs(target - position) > 1) {
        if (fromGrowth && pending.aimed !== null && Math.abs(pending.aimed - target) <= 1) return;
        pending.aimed = target;
        aim(target, end);
        return;
      }
      landing = null;
      stopGlide();
    }
    if (!following) return;
    const remaining = geometry.end - position;
    if (remaining <= 1) return;
    if (remaining <= LANDING_SNAP) write(geometry.end);
    else if (live()) follow();
    else jumpToEnd();
  };

  const stopAtReply = () => {
    stoppedAt = generation;
    following = false;
    reportAtEnd(false);
  };

  const aimAtEnd = async () => {
    if (!following) return;
    const streaming = options.streamingReply();
    const geometry = await read(streaming ?? lastReply);
    if (!geometry || !following) return;
    if (glide.isHeadingTo(geometry.end)) return;
    const end = resolveFollowGlideTarget(geometry.end, position);
    const reply = geometry.reply;
    lastReply = streaming;
    if (end === null) {
      stopGlide();
      return;
    }
    let target = end;
    if (reply) {
      const limit = Math.max(0, reply.top - REPLY_START_GAP);
      if (!stoppable.has(reply.key)) stoppable.set(reply.key, position <= limit + 1);
      const held = stoppable.get(reply.key) === true
        ? resolveFollowStop(end, { limit, bottom: reply.bottom }, geometry.viewport - geometry.footer)
        : null;
      if (held?.hold) {
        target = held.target;
        stoppable.set(reply.key, false);
        landing = { key: reply.key, generation, aimed: target };
        stopAtReply();
      }
    }
    if (Math.abs(target - position) <= 1) {
      stopGlide();
      return;
    }
    if (target - position > geometry.viewport) write(target - geometry.viewport);
    aim(target, geometry.end);
  };
  const follow = () => {
    followFrame ??= nextFrame(() => {
      followFrame = null;
      void aimAtEnd();
    });
  };

  const passStop = () => {
    const reply = options.streamingReply() ?? lastReply;
    if (reply !== null) stoppable.set(reply, false);
  };
  const resume = () => {
    following = true;
    stoppedAt = null;
    expanded = null;
    landing = null;
    passStop();
    reportAtEnd(true);
  };
  const unpin = () => {
    nextFrame(() => {
      if (!following || gliding) return;
      void read(null).then((geometry) => {
        if (geometry && following && !gliding && live()) write(geometry.scroll);
      });
    });
  };
  const arrive = () => {
    if (turnRunning() && stoppedAt === generation) return;
    resume();
    if (live()) follow();
  };

  const arriveIfStillAtEnd = () => {
    nextFrame(() => void read(null).then((geometry) => {
      if (geometry && !following && geometry.end - geometry.scroll <= 1) arrive();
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

  const release = () => {
    generation += 1;
    following = false;
    landing = null;
    expanded = null;
    forgetTimers();
    stopGlide();
  };

  const toEnd = () => {
    const asked = generation;
    resume();
    stopGlide();
    forgetTimers();
    jumpToEnd();
    if (live()) unpin();
    for (const ms of END_CHECKS_MS) later(ms, () => {
      if (!following || asked !== generation) return;
      void read(null).then((geometry) => {
        if (!geometry || !following || geometry.end - position <= AT_END_BAND || glide.isAimedAt(geometry.end)) return;
        jumpToEnd();
        if (live()) unpin();
      });
    });
  };

  return {
    atEnd: () => atEnd,
    toEnd,
    release,
    sent() {
      passStop();
      lastReply = null;
      sendUntil = now() + SEND_GLIDE_WINDOW_MS;
      if (following && live()) {
        unpin();
        follow();
      } else {
        toEnd();
      }
    },
    wheel(deltaY: number) {
      if (deltaY > 0) {
        stoppedAt = null;
        return;
      }
      if (deltaY === 0 || (!following && landing === null)) return;
      const before = position;
      const wasFollowing = following;
      release();
      const asked = generation;
      later(NESTED_WHEEL_CHECK_MS, () => void read(null).then((geometry) => {
        if (!geometry || asked !== generation || following) return;
        if (wasFollowing && live() && geometry.scroll >= before - 1) {
          resume();
          follow();
        } else if (geometry.end - geometry.scroll > AT_END_BAND) {
          reportAtEnd(false);
        }
      }));
    },
    scrolled({ offset, content, viewport }: FollowedScroll) {
      const shrank = content < contentLength - 1;
      contentLength = content;
      const below = content - offset - viewport;
      const ownEndJump = now() < endJumpUntil;
      endJumpUntil = 0;
      const own = writes.length > 0 && offset >= Math.min(...writes) - 1 && offset <= Math.max(...writes) + 1;
      if (own) writes = writes.slice(-REMEMBERED_WRITES / 4);
      else {
        const up = offset < position - 1;
        position = offset;
        writes = [];
        if (up && !shrank && following && below > 1) release();
      }
      if (following || landing) return;
      const staleOffsetPastEnd = below < -1 && offset > 1;
      if (staleOffsetPastEnd) return;
      if (ownEndJump && below <= 1) {
        arriveIfStillAtEnd();
        return;
      }
      if (below <= 1 || (below <= AT_END_BAND && !atEnd)) arrive();
      else if (below > AT_END_BAND) reportAtEnd(false);
    },
    expand() {
      if (landing) {
        landing = null;
        stopGlide();
        return;
      }
      if (!following) return;
      release();
      expanded = { generation, grew: false };
      write(position);
    },
    grew() {
      yields = 0;
      if (following) {
        if (live()) follow();
        else jumpToEnd();
      } else if (atEnd || expanded) {
        offerEnd();
      }
      if (landing) void landed(true);
    },
    runningChanged() {
      const next = options.running();
      if (next === wasRunning) return;
      wasRunning = next;
      if (next) {
        if (following) unpin();
        return;
      }
      turnEndUntil = now() + TURN_END_GLIDE_WINDOW_MS;
      if (!following && stoppedAt === generation) nextFrame(() => void read(null).then((geometry) => {
        if (geometry && !following && geometry.end - geometry.scroll <= AT_END_BAND) arrive();
      }));
    },
    reset(startAtEnd: boolean) {
      release();
      following = startAtEnd;
      stoppable = new Map();
      lastReply = null;
      stoppedAt = null;
      sendUntil = 0;
      turnEndUntil = 0;
      endJumpUntil = 0;
      writes = [];
      wasRunning = options.running();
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
