import { FLOATING_COMPOSER_DEFAULT_TAIL_INSET_PX, resolveComposerTailInset } from "@/components/chat/composer/state/composerTailInset";

const COMPOSER_GAP = resolveComposerTailInset(0, 0);
const DEFAULT_COMPOSER_HEIGHT = FLOATING_COMPOSER_DEFAULT_TAIL_INSET_PX - COMPOSER_GAP;

export type ComposerTailInput = { height: number; persistentHeight: number; readOnly: boolean; working: boolean; settled: boolean };

export function createComposerTailRule() {
  let resting: number | undefined;
  let carry: number | undefined;

  const idleInset = ({ height, persistentHeight, readOnly, settled }: ComposerTailInput) => {
    const base = height - persistentHeight;
    const lowest = !readOnly && base > 0 ? Math.min(resting ?? base, base) : resting;
    if (settled) resting = lowest;
    return resolveComposerTailInset(lowest === undefined ? DEFAULT_COMPOSER_HEIGHT : lowest + persistentHeight, height);
  };

  return {
    inset(input: ComposerTailInput) {
      const idle = idleInset(input);
      if (!input.working) {
        if (input.settled) carry = undefined;
        return idle;
      }
      const whole = input.height + COMPOSER_GAP;
      const extra = Math.max(0, whole - idle);
      const allowed = Math.min(carry ?? extra, extra);
      if (input.settled) carry = allowed;
      return Math.max(idle, whole - allowed);
    },
    settle() {
      if (carry !== undefined) carry = 0;
    },
    forget() {
      resting = undefined;
      carry = undefined;
    },
  };
}
