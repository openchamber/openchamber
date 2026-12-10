import { useLayoutEffect, useRef } from "react";

import { FireworksAnimation } from "@/components/ui/FireworksAnimation";
import { fireworksShowFor } from "@/components/ui/fireworksShows";

import { FIREWORKS_FROZEN_MS, FIREWORKS_TEST_ID, fireworksStates } from "../../../src/ui/fireworks/fireworks.states";

declare global {
  interface Window {
    __seekAnimations?: typeof seekAnimations;
  }
}

const enableAnimations = () => {
  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      continue;
    }
    for (let index = rules.length - 1; index >= 0; index--) {
      const rule = rules[index];
      if (rule instanceof CSSStyleRule && rule.selectorText.startsWith("*") && rule.style.getPropertyPriority("animation-name") === "important") sheet.deleteRule(index);
    }
  }
};

export const seekAnimations = (ms: number) => {
  for (const animation of document.getAnimations()) {
    animation.pause();
    animation.currentTime = ms;
  }
};

const fixture = (state: (typeof fireworksStates)[number]) =>
  function FireworksFixture() {
    const root = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
      enableAnimations();
      root.current?.querySelector(".fireworks-overlay")?.setAttribute("data-testid", FIREWORKS_TEST_ID);
      seekAnimations(FIREWORKS_FROZEN_MS);
      window.__seekAnimations = seekAnimations;
    }, []);
    const show = fireworksShowFor({ kind: state.kind }, state.celebration);
    return (
      <div ref={root} style={{ width: 1280, height: 800 }}>
        <FireworksAnimation isActive burstKey={1} show={show} />
      </div>
    );
  };

export const fireworksFixtures = fireworksStates.map((state) => [state.unit, fixture(state)] as const);
