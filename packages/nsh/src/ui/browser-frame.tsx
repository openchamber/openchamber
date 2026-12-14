import { effect, reduceMotion, signal, View } from "nsh";
import type { JSX } from "nsh";

import { t } from "../lib/i18n";
import { ClockPaused, clockStep } from "./clock";

export type BrowserFrameContentProps = {
  src: string;
  title: string;
  onLoad: () => void;
};

export type BrowserFrameProps = {
  src: string;
  title: string;
  waitMs?: number;
  renderFrame?: (props: BrowserFrameContentProps) => JSX.Element;
  testID?: string;
};

const FRAME_WAIT_MS = 15_000;

export function BrowserFrame(props: BrowserFrameProps) {
  const mountedAt = Date.now();
  const loaded = signal(false);
  const waitOver = signal((props.waitMs ?? FRAME_WAIT_MS) <= 0);
  const active = () => !loaded() && !waitOver();
  const paused = ClockPaused();
  const second = clockStep(active, "second");

  effect(() => {
    if (!active() || paused) return;
    second();
    if (Date.now() - mountedAt >= (props.waitMs ?? FRAME_WAIT_MS)) waitOver.set(true);
  });

  const dimmed = () => waitOver() || (!reduceMotion() && second() % 2 === 1);
  const onLoad = () => loaded.set(true);

  return (
    <View class="relative h-full w-full">
      <View testID={props.testID} class="h-full w-full bg-white" role="group" accessibilityLabel={props.title}>
        {props.renderFrame?.({
          get src() { return props.src; },
          get title() { return props.title; },
          onLoad,
        })}
      </View>
      {!loaded() ? (
        <View
          testID={props.testID ? `${props.testID}-progress` : undefined}
          role="progressbar"
          accessibilityLabel={t("common.loading")}
          class="pointer-events-none absolute start-0 end-0 top-0 h-0.5 overflow-hidden"
        >
          <View
            testID={props.testID ? `${props.testID}-bar` : undefined}
            accessibilityElementsHidden
            class={`h-full w-1/3 bg-primary ${dimmed() ? "opacity-40" : ""}`}
          />
        </View>
      ) : null}
    </View>
  );
}
