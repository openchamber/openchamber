import { Text, View } from "nsh";
import type { JSX } from "nsh";
import { touchType } from "../host/touch-type";
import { cx } from "./class-names";

export type SectionProps = {
  title: string;
  caption?: string;
  subtitle?: string;
  actions?: JSX.Element;
  children: JSX.Element;
  testID?: string;
};

export function Section(props: SectionProps) {
  return (
    <View testID={props.testID} class="flex min-w-0 flex-col gap-2">
      <View
        class={cx(
          "flex flex-wrap justify-between gap-x-2 gap-y-1",
          props.subtitle ? "items-start" : props.actions ? "items-center" : "items-baseline",
        )}
      >
        <View class="flex min-w-0 max-w-full shrink flex-col gap-0.5">
          <Text class={cx("font-semibold text-foreground", touchType() ? "text-[16px] leading-[23px]" : "text-[13.5px] leading-[20px]")}>{props.title}</Text>
          {props.subtitle ? <Text class={cx("min-w-0 max-w-full truncate text-muted-foreground", touchType() ? "text-[16px] leading-[23px]" : "text-[12px] leading-[17px]")}>{props.subtitle}</Text> : null}
        </View>
        {props.actions ?? (props.caption ? <Text class={cx("min-w-0 max-w-full truncate text-muted-foreground", touchType() ? "text-[16px] leading-[23px]" : "text-[12px] leading-[17px]")}>{props.caption}</Text> : null)}
      </View>
      {props.children}
    </View>
  );
}
