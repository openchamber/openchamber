import { cleanup, context, effect, reduceMotion, signal, untracked } from "nsh";
import type { Bounds, ViewRef } from "nsh";

import { FLOATING_COMPOSER_DEFAULT_TAIL_INSET_PX } from "@/components/chat/composer/state/composerTailInset";

import { createComposerTailRule } from "./composer-tail-rule";

const WORKING_SETTLE_MS = 600;

export const ComposerPersistentRowsHeight = context<(height: number) => void>(() => undefined);

export function createComposerTailInset(options: { expanded: () => boolean; working?: () => boolean; readOnly?: () => boolean }) {
  const inset = signal(FLOATING_COMPOSER_DEFAULT_TAIL_INSET_PX);
  const slotHeight = signal(0);
  const rule = createComposerTailRule();
  const working = () => options.working?.() ?? false;
  let persistentHeight = 0;
  let frame: number | null = null;
  const publish = (settled: boolean) => untracked(() => {
    if (options.expanded()) {
      rule.forget();
      return;
    }
    const height = slotHeight();
    if (height > 0) inset.set(rule.inset({ height, persistentHeight, readOnly: options.readOnly?.() ?? false, working: working(), settled }));
  });
  const changed = () => {
    publish(false);
    frame ??= requestAnimationFrame(() => {
      frame = null;
      publish(true);
    });
  };
  cleanup(() => { if (frame !== null) cancelAnimationFrame(frame); });
  effect(() => {
    const running = working();
    changed();
    if (!running) return;
    const timer = setTimeout(() => {
      rule.settle();
      changed();
    }, WORKING_SETTLE_MS);
    return () => clearTimeout(timer);
  });
  return {
    tailInset: () => inset(),
    height: () => slotHeight(),
    onLayout: ({ bounds }: { bounds: Bounds }) => {
      slotHeight.set(Math.round(bounds.size.height));
      changed();
    },
    onPersistentRowsHeight: (height: number) => {
      persistentHeight = Math.round(height);
      changed();
    },
  };
}

const DRAFT_EXIT_MS = 120;
const COMPOSER_MOVE_MS = 180;

/**
 * The draft screen's centered composer moving to the chat's bottom once the draft's first
 * message created the session, as React's useComposerPresentation: the draft layout stays
 * 120 ms while it fades, then the same composer view glides to its new frame. Other
 * transitions (switching sessions, opening a draft) change at once.
 */
export function createComposerPresentation(options: {
  draftOpen: () => boolean;
  currentSessionId: () => string | null;
  materializedDraftSessionId: () => string | null;
  expanded: () => boolean;
  compactDraftLayout: () => boolean;
  clearMaterializedDraftSession: (sessionId: string) => void;
}) {
  const exiting = signal(false);
  let slot: ViewRef | undefined;
  let wasOpen = untracked(options.draftOpen);
  let layoutWasVisible = wasOpen;
  const animates = () => {
    const session = options.currentSessionId();
    return session !== null && options.materializedDraftSessionId() === session;
  };

  effect(() => {
    const open = options.draftOpen();
    const previous = wasOpen;
    wasOpen = open;
    if (open) {
      exiting.set(false);
      return;
    }
    if (!previous || !untracked(animates)) return;
    exiting.set(true);
    const timer = setTimeout(() => {
      // The glide covers the frame change of this turn, so it starts before the layout leaves.
      if (!untracked(reduceMotion) && !untracked(options.compactDraftLayout) && !untracked(options.expanded)) {
        slot?.animateLayout({ type: "bezier", bezier: [0.22, 1, 0.36, 1], duration: COMPOSER_MOVE_MS });
      }
      exiting.set(false);
    }, DRAFT_EXIT_MS);
    return () => clearTimeout(timer);
  });

  const draftLayoutVisible = () => options.draftOpen() || exiting();

  effect(() => {
    const visible = draftLayoutVisible();
    const session = options.currentSessionId();
    const left = layoutWasVisible && !visible && session !== null;
    layoutWasVisible = visible;
    if (!left || !session) return;
    untracked(() => options.clearMaterializedDraftSession(session));
  });

  return {
    slotRef: (view: ViewRef) => {
      slot = view;
    },
    draftLayoutVisible,
    draftPresentationExiting: () => exiting(),
    floatingComposer: () => !draftLayoutVisible() && !options.expanded(),
  };
}
