import { cleanup, effect, signal, type Accessor } from "nsh";

import { memo } from "../../state/bind";

const SKELETON_AFTER_MS = 300;

export function chatLeftOnScreen(chat: {
  session: () => string | null;
  findingPlace: () => boolean;
  mayCover: () => boolean;
}): Accessor<string | null> {
  let session: string | null = null;
  let placed: string | null = null;
  let left: string | null = null;
  return memo(() => {
    const id = chat.session();
    if (id !== session) {
      if (placed === session) left = session;
      session = id;
    }
    if (!chat.findingPlace()) {
      placed = id;
      left = null;
    } else if (!chat.mayCover()) {
      left = null;
    }
    return left;
  });
}

const skeletonTimer = (done: () => void): (() => void) => {
  const timer = setTimeout(done, SKELETON_AFTER_MS);
  return () => clearTimeout(timer);
};

export function waitBeforeSkeleton(chat: { sessionId: () => string | null; pending: () => boolean }, startTimer = skeletonTimer): Accessor<boolean> {
  const over = signal<string | null>(null);
  let current: string | null = null;
  let hasLeft = false;
  const waits = memo(() => {
    const id = chat.sessionId();
    if (id !== current) {
      hasLeft = current !== null;
      current = id;
    }
    return id !== null && hasLeft && over() !== id && chat.pending();
  });
  effect(() => {
    const id = chat.sessionId();
    over.set(null);
    cleanup(startTimer(() => over.set(id)));
  });
  return waits;
}
