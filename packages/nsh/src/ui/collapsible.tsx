import { context, createMotion, signal, Text, View } from "nsh";
import type { JSX } from "nsh";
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
  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={props.accessibilityLabel}
      accessibilityState={{ expanded: state?.open() ?? false, disabled: state?.disabled() ?? false }}
      disabled={state?.disabled()}
      onPress={() => state?.toggle()}
      class={`w-full flex-row items-center justify-between rounded-[9px] px-2 py-1.5 text-foreground hover:bg-interactive-hover focus-visible:ring-2 focus-visible:ring-ring ${props.class ?? ""}`}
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
  return (
    <If when={state?.open() ?? true}>
      <CollapsiblePanel {...props} />
    </If>
  );
}

function CollapsiblePanel(props: CollapsibleContentProps) {
  const fade = createMotion({ enter: "fadeIn", duration: 100, easing: "easeOut" });
  return (
    <View testID={props.testID} class={props.class} style={fade.style}>
      {props.children}
    </View>
  );
}
