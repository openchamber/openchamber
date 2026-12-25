import { context, createAnimatedValue, effect, reduceMotion, signal, Text, View } from "nsh";
import type { JSX, ViewRef } from "nsh";
import { Collapsible as BaseCollapsible } from "nsh/base";

type CollapsibleState = {
  open: () => boolean;
  disabled: () => boolean;
  toggle: () => void;
};

const CollapsibleContext = context<CollapsibleState | null>(null);

export type CollapsibleProps = {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  disabled?: boolean;
  content?: JSX.Element;
  children?: JSX.Element;
  class?: string;
  testID?: string;
};

export function Collapsible(props: CollapsibleProps) {
  const own = signal(props.defaultOpen ?? false);
  const open = () => props.open ?? own();
  const state: CollapsibleState = {
    open,
    disabled: () => props.disabled === true,
    toggle: () => {
      if (props.disabled) return;
      const next = !open();
      if (props.open === undefined) own.set(next);
      props.onOpenChange?.(next);
    },
  };
  return (
    <CollapsibleContext.Provider value={state}>
      <BaseCollapsible testID={props.testID} open={open()} class={props.class} content={props.content}>
        {props.children}
      </BaseCollapsible>
    </CollapsibleContext.Provider>
  );
}

export type CollapsibleTriggerProps = {
  label?: string;
  children?: JSX.Element;
  class?: string;
  testID?: string;
  accessibilityLabel?: string;
};

export function CollapsibleTrigger(props: CollapsibleTriggerProps) {
  const state = CollapsibleContext();
  let trigger: ViewRef | null = null;
  return (
    <View
      ref={(node) => { trigger = node; }}
      testID={props.testID}
      role="button"
      accessibilityLabel={props.accessibilityLabel}
      accessibilityState={{ expanded: state?.open() ?? false, disabled: state?.disabled() ?? false }}
      disabled={state?.disabled()}
      onPress={() => {
        trigger?.focus();
        state?.toggle();
      }}
      class={`w-full max-[1025px]:pointer-coarse:min-h-9 flex-row items-center justify-between rounded-[9px] px-2 py-1.5 text-foreground hover:bg-interactive-hover focus-visible:ring-2 focus-visible:ring-ring ${props.class ?? ""}`}
    >
      {props.label === undefined ? props.children : <Text>{props.label}</Text>}
    </View>
  );
}

export type CollapsibleContentProps = {
  children?: JSX.Element;
  class?: string;
  testID?: string;
};

export function CollapsibleContent(props: CollapsibleContentProps) {
  const state = CollapsibleContext();
  const open = () => state?.open() ?? true;
  const mounted = signal(open());
  const opacity = createAnimatedValue(open() ? 1 : 0);
  effect(() => {
    const next = open();
    if (reduceMotion()) {
      opacity.set(Number(next));
      mounted.set(next);
      return;
    }
    if (next) mounted.set(true);
    let current = true;
    void opacity.timing(Number(next), { duration: 100, easing: "easeOut" }).then(({ finished }) => {
      if (current && finished && !next) mounted.set(false);
    });
    return () => { current = false; };
  });
  return (
    <If when={mounted()}>
      <View testID={props.testID} class={props.class} style={{ opacity }} accessibilityElementsHidden={!open()}>
        {props.children}
      </View>
    </If>
  );
}
