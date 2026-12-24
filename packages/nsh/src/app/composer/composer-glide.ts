import { cleanup, createAnimatedValue } from "nsh";
import type { ViewProps, ViewRef } from "nsh";

import { COMPOSER_MOVE_MS, takeDeparture } from "../draft/draft-exit";

const EASING: [number, number, number, number] = [0.22, 1, 0.36, 1];

export function createComposerGlide(sessionId: string | null) {
  const from = takeDeparture(sessionId);
  if (!from) return { start: () => undefined, style: (): ViewProps["style"] => undefined };
  const x = createAnimatedValue(0);
  const y = createAnimatedValue(from.rise);
  let started = false;
  let mounted = true;
  cleanup(() => { mounted = false; });
  const start = (node: ViewRef | null) => {
    if (!node || started) return;
    started = true;
    void node.measure().then((box) => {
      if (!mounted) return;
      if (box) {
        x.set(from.x - box.pagePosition.x);
        y.set(from.y - box.pagePosition.y);
      }
      void x.timing(0, { duration: COMPOSER_MOVE_MS, easing: EASING });
      void y.timing(0, { duration: COMPOSER_MOVE_MS, easing: EASING });
    });
  };
  const style = (): ViewProps["style"] => ({ transform: [{ translateX: x }, { translateY: y }] });
  return { start, style };
}
