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
const SHRINK_CLAMP_MS = 250;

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
};

export const browserFrame = (run: (time: number) => void) => {
  const frame = requestAnimationFrame(run);
  return () => cancelAnimationFrame(frame);
};

export function createEndFollow(options: EndFollowOptions) {
  const nextFrame = options.nextFrame ?? browserFrame;
  const now = options.now ?? (() => performance.now());
  let following = options.following ?? true;
  let keeping = following;
  let atEnd = true;
  let generation = 0;
  let stoppedAt: number | null = null;
  let expanded: { generation: number; grew: boolean } | null = null;
  let stoppable = new Map<string, boolean>();
  let lastReply: string | null = null;
  let entering = true;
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
  const keepEnd = (next: boolean) => {
    approach = null;
    if (next === keeping) return;
    keeping = next;
    options.keepEnd(next);
  };
  const write = (offset: number) => {
    position = offset;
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
  const read = async (replyKey: string | null): Promise<EndGeometry | null> => {
    const asked = generation;
    const geometry = await options.read(replyKey);
    if (!geometry || disposed || asked !== generation) return null;
    position = geometry.scroll;
    return geometry;
  };

  const holdAtEnd = async () => {
    if (!following) return;
    const streaming = options.streamingReply();
    const geometry = await read(streaming ?? lastReply);
    if (!geometry || !following) return;
    const { reply, end, scroll } = geometry;
    lastReply = streaming;
    const opened = entering;
    entering = false;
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
  };
  const follow = () => {
    followFrame ??= nextFrame(() => {
      followFrame = null;
      void holdAtEnd();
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
    passStop();
    keepEnd(true);
    reportAtEnd(true);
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
    expanded = null;
    keepEnd(false);
    forgetTimers();
  };

  const toEnd = () => {
    const asked = generation;
    resume();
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
    toEnd,
    release,
    sent() {
      passStop();
      lastReply = null;
      sendUntil = now() + SEND_FOLLOW_WINDOW_MS;
      if (following && live()) follow();
      else toEnd();
    },
    wheel(deltaY: number) {
      if (deltaY > 0) {
        stoppedAt = null;
        return;
      }
      if (deltaY === 0 || !following) return;
      const before = position;
      release();
      const asked = generation;
      later(NESTED_WHEEL_CHECK_MS, () => void read(null).then((geometry) => {
        if (!geometry || asked !== generation || following) return;
        if (live() && geometry.scroll >= before - 1) {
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
      const up = offset < reportedOffset - 1;
      reportedOffset = offset;
      position = offset;
      if (up && following && below > 1) {
        if (now() < clampUntil) {
          if (keeping) options.scrollToEnd();
          else if (live()) follow();
        } else if (!shrank) {
          release();
        }
      }
      if (following) return;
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
      if (!following) return;
      release();
      expanded = { generation, grew: false };
    },
    grew(by = 0) {
      if (by < 0) clampUntil = now() + SHRINK_CLAMP_MS;
      if (following && keeping && now() < clampUntil) options.scrollToEnd();
      if (following && approach && by > 0) {
        approach.end += by;
        write(Math.min(approach.end, approach.furthest));
      }
      if (following) {
        readsLeft = READS_PER_GROWTH;
        if (live()) follow();
        else if (!keeping) {
          keepEnd(true);
          jumpToEnd();
        }
      } else if (atEnd || expanded) {
        offerEnd();
      }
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
