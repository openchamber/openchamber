import { Text, View } from "nsh";
import type { JSX } from "nsh";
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
  return () => {
    const { title, caption, subtitle, actions, children } = props;
    return (
      <View testID={props.testID} class="flex min-w-0 flex-col gap-2">
        <View
          class={cx(
                    "flex flex-wrap justify-between gap-x-2 gap-y-1",
                    subtitle ? "items-start" : "items-baseline",
                  )}
        >
          <View class="flex min-w-0 flex-col gap-0.5">
            <Text class="text-[13.5px] leading-[20px] font-semibold text-foreground">{title}</Text>
            {subtitle ? <Text class="truncate text-[12px] leading-[17px] text-muted-foreground">{subtitle}</Text> : null}
          </View>
          {actions ?? (caption ? <Text class="truncate text-[12px] leading-[17px] text-muted-foreground">{caption}</Text> : null)}
        </View>
        {children}
      </View>
    );
  };
}
