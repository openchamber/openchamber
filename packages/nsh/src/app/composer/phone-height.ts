import { keyboardFrame, safeAreaInsets, signal, windowSize } from "nsh";
import type { ViewRef } from "nsh";

import { getComposerHeightLimit } from "@/components/chat/composer/editor/heightLimit";
import { MOBILE_COMPOSER_BOUND_GAP_PX } from "@/components/chat/composer/input/composerInputLimits";

import { MOBILE_HEADER_HEIGHT } from "../../ui/mobile-header/mobile-header";

export function createPhoneHeight(editorHeight: () => number) {
  const insets = safeAreaInsets();
  const around = signal<number | null>(null);
  return {
    onLayout: ({ bounds }: { bounds: { size: { height: number } } }) => around.set(Math.max(0, bounds.size.height - editorHeight())),
    limit(maxLinesHeight: number): number {
      const surroundingHeight = around() ?? undefined;
      const boundHeight = windowSize().height - keyboardFrame().height - insets().top - MOBILE_HEADER_HEIGHT;
      return getComposerHeightLimit({ maxLinesHeight, boundHeight, surroundingHeight, boundGapPx: MOBILE_COMPOSER_BOUND_GAP_PX });
    },
  };
}
