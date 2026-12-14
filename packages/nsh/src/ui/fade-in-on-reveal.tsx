import { cleanup, context, reduceMotion, signal, untracked, View } from "nsh";
import type { JSX } from "nsh";

import { cx } from "./class-names";

type FadeInDisabledProviderProps = {
  disabled: boolean;
  children: JSX.Element;
};

type FadeInOnRevealProps = {
  children: JSX.Element;
  className?: string;
  skipAnimation?: boolean;
  forceAnimation?: boolean;
  ignoreContextDisabled?: boolean;
  respectReducedMotion?: boolean;
};

const FadeInDisabledContext = context<() => boolean>(() => false);

export function FadeInDisabledProvider(props: FadeInDisabledProviderProps) {
  return (
    <FadeInDisabledContext.Provider value={() => props.disabled}>
      {props.children}
    </FadeInDisabledContext.Provider>
  );
}

export function FadeInOnReveal(props: FadeInOnRevealProps) {
  const disabled = FadeInDisabledContext();
  const animate = untracked(() =>
    props.forceAnimation === true &&
    !props.skipAnimation &&
    (props.ignoreContextDisabled || !disabled()) &&
    (!props.respectReducedMotion || !reduceMotion())
  );

  if (!animate) return <>{props.children}</>;

  const visible = signal(false);
  const frame = requestAnimationFrame(() => visible.set(true));
  cleanup(() => cancelAnimationFrame(frame));

  return (
    <View class={cx(
      "w-full transition-all duration-300 ease-out",
      visible() ? "opacity-100 translate-y-0" : "opacity-0 translate-y-2",
      props.className,
    )}>
      {props.children}
    </View>
  );
}
