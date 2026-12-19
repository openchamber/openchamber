import { cleanup, effect, signal, untracked } from "nsh";
import type { Accessor } from "nsh";

const STEER_WAIT_GRACE_MS = 1500;

export const BUBBLE_CORNERS = { topLeft: 12, topRight: 12, bottomRight: 4, bottomLeft: 12 };

export const remainingSteerWaitGrace = (created: number): number => {
  if (created <= 0) return STEER_WAIT_GRACE_MS;
  return Math.min(STEER_WAIT_GRACE_MS, Math.max(0, created + STEER_WAIT_GRACE_MS - Date.now()));
};

export function useShownSteerWait(messageId: Accessor<string>, waiting: Accessor<boolean>, created: Accessor<number>): Accessor<boolean> {
  const shown = signal<string | null>(null);
  effect(() => {
    const id = messageId();
    if (!waiting()) return;
    const grace = remainingSteerWaitGrace(untracked(created));
    if (grace === 0) {
      untracked(() => shown.set(id));
      return;
    }
    const timer = setTimeout(() => shown.set(id), grace);
    cleanup(() => clearTimeout(timer));
  });
  return () => waiting() && shown() === messageId();
}
