import { useLayoutEffect } from "react";

import { Button } from "@/components/ui/button";
import { FireworksProvider, useFireworksCelebration } from "@/contexts/FireworksContext";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";

import {
  FIREWORKS_CONTEXT_DISMISS_KEY,
  FIREWORKS_CONTEXT_FRAME_HEIGHT,
  FIREWORKS_CONTEXT_LOCALE,
  FIREWORKS_CONTEXT_TRIGGER_KEY,
  fireworksContextStates,
} from "../../../src/ui/fireworks-context.states";
import { Tagger } from "./tag";

type State = (typeof fireworksContextStates)[number];

const dates = {
  ordinary: [5, 9],
  halloween: [10, 31],
  newYear: [1, 1],
  valentines: [2, 14],
};

function runAtCelebration(state: State, run: () => void) {
  const RealDate = globalThis.Date;
  const [month, day] = dates[state.props.celebration ?? "ordinary"];
  const date = new RealDate(2026, month - 1, day, 12).getTime();
  globalThis.Date = new Proxy(RealDate, {
    construct: (target, args, newTarget) => Reflect.construct(target, args.length ? args : [date], newTarget),
  });
  try {
    run();
  } finally {
    globalThis.Date = RealDate;
  }
}

function tagOverlays(root: HTMLElement) {
  for (const { id } of fireworksContextStates) {
    const overlay = root.querySelector<HTMLElement>(`[data-testid="${id}"] > .fireworks-overlay`);
    if (!overlay || overlay.dataset.capturedBurst === overlay.dataset.burstKey) continue;

    overlay.dataset.testid = `${id}-overlay`;
    overlay.style.display = "block";
    overlay.dataset.capturedBurst = overlay.dataset.burstKey;

    for (const animation of overlay.getAnimations({ subtree: true })) {
      animation.pause();
      animation.currentTime = 480;
    }
  }
}

function Triggers({ state }: { state: State }) {
  const { t } = useI18n();
  const { triggerFireworks, dismissFireworks } = useFireworksCelebration();
  useLayoutEffect(() => {
    if (state.initialOptions) runAtCelebration(state, () => triggerFireworks(state.initialOptions));
  }, [state, triggerFireworks]);
  return (
    <div className="flex items-start gap-2 p-2">
      <Button
        data-testid={`${state.id}-trigger`}
        variant="ghost"
        size="xs"
        disabled={state.disabled}
        onClick={() => runAtCelebration(state, () => triggerFireworks(state.options))}
      >
        {t(state.triggerKey ?? FIREWORKS_CONTEXT_TRIGGER_KEY)}
      </Button>
      <Button data-testid={`${state.id}-dismiss`} variant="ghost" size="xs" disabled={state.disabled} onClick={dismissFireworks}>
        {t(FIREWORKS_CONTEXT_DISMISS_KEY)}
      </Button>
    </div>
  );
}

function Frames() {
  const { locale, setLocale } = useI18n();
  useLayoutEffect(() => {
    void setLocale(FIREWORKS_CONTEXT_LOCALE);
    const referenceStyles = document.querySelector("head > style")?.sheet;
    for (const rule of Array.from(referenceStyles?.cssRules ?? [])) {
      if (rule instanceof CSSStyleRule && rule.selectorText === "*, *::before, *::after") {
        rule.style.removeProperty("animation");
      }
    }
  }, [setLocale]);

  if (locale !== FIREWORKS_CONTEXT_LOCALE) return null;
  return (
    <div className="flex h-[800px] w-[1280px] flex-col items-start gap-2 p-4">
      <Tagger apply={tagOverlays} />
      {fireworksContextStates.map((state) => (
        <div
          key={state.id}
          data-testid={state.id}
          dir={state.direction}
          className="shrink-0 bg-background"
          style={{ width: state.width, height: FIREWORKS_CONTEXT_FRAME_HEIGHT }}
        >
          {state.outsideProvider ? <Triggers state={state} /> : (
            <FireworksProvider>
              {state.empty ? null : <Triggers state={state} />}
            </FireworksProvider>
          )}
        </div>
      ))}
    </div>
  );
}

export function FireworksProviderFixture() {
  return <I18nProvider><Frames /></I18nProvider>;
}
