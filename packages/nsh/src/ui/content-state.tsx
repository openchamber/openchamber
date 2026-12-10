import { cleanup, signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import { Spinner } from "./spinner";

export type ContentStateProps = {
  icon?: JSX.Element;
  title: string;
  description?: string;
  actions?: JSX.Element;
  class?: string;
  testID?: string;
};

export function ContentState(props: ContentStateProps) {
  return (
    <View
      testID={props.testID}
      class={`h-full min-h-0 flex-1 flex-col items-center justify-center gap-3 p-6 ${props.class ?? ""}`}
    >
      {props.icon}
      <View class="w-full max-w-md flex-col items-center gap-1">
        <Text
          testID={props.testID ? `${props.testID}-title` : undefined}
          class="max-w-full text-center text-[14px] leading-[20px] text-foreground"
        >
          {props.title}
        </Text>
        <If when={props.description}>
          <Text
            testID={props.testID ? `${props.testID}-description` : undefined}
            class="self-stretch text-center text-[16px] leading-[24px] text-muted-foreground"
          >
            {props.description}
          </Text>
        </If>
      </View>
      <If when={props.actions}>
        <View class="flex-row flex-wrap items-center justify-center gap-2">{props.actions}</View>
      </If>
    </View>
  );
}

export const LOADING_STATE_DELAY_MS = 200;

export type ContentLoadingStateProps = {
  label: string;
  class?: string;
  testID?: string;
};

export function ContentLoadingState(props: ContentLoadingStateProps) {
  const shown = signal(false);
  const timer = setTimeout(() => shown.set(true), LOADING_STATE_DELAY_MS);
  cleanup(() => clearTimeout(timer));
  return (
    <View
      testID={props.testID}
      accessibilityLabel={props.label}
      accessibilityLiveRegion="polite"
      class={`h-full min-h-0 flex-1 flex-col items-center justify-center gap-2 p-6 text-muted-foreground ${props.class ?? ""}`}
    >
      <If when={shown()}>
        <View testID={props.testID ? `${props.testID}-spinner` : undefined}>
          <Spinner class="size-5" />
        </View>
        <Text testID={props.testID ? `${props.testID}-label` : undefined} class="text-[16px] leading-[24px]">
          {props.label}
        </Text>
      </If>
    </View>
  );
}
