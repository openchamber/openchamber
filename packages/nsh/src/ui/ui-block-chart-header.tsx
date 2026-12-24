import { Text, View } from "nsh";

import { cx } from "./class-names";
import { faded, plotColor, unitLeads, unitSuffix } from "./ui-block-kit";
import type { Series, SeriesFocus } from "./ui-block-kit";
import { META } from "./ui-block-tones";

export function ChartHeader(props: { series: Series[]; focus: SeriesFocus; stripedFirst?: (color: string) => string }) {
  return () =>
    props.series.length < 2 ? null : (
      <View class="flex-row flex-wrap items-center gap-x-3 gap-y-1">
        {props.series.map((item, index) => {
          const color = plotColor(index);
          const focused = () => props.focus.focused();
          return (
            <View
              role="button"
              accessibilityState={{ selected: props.focus.picked() === index }}
              onMouseEnter={() => props.focus.hover(index)}
              onMouseLeave={() => props.focus.hover(null)}
              onPress={() => props.focus.toggle(index)}
              class={cx(
                "min-w-0 flex-row items-center gap-1.5 text-muted-foreground hover:text-foreground pointer-coarse:min-h-9",
                focused() === index && "text-foreground",
                focused() !== null && focused() !== index && "opacity-40",
              )}
            >
              <View
                class="size-2.5 shrink-0 rounded-[3px]"
                style={props.stripedFirst && index === 0 ? { backgroundColor: faded(color, 0.28), backgroundImage: props.stripedFirst(color) } : { backgroundColor: color }}
              />
              <Text class={META}>{item.name}</Text>
            </View>
          );
        })}
      </View>
    );
}

export function HeadlineUnit(props: { unit?: string; leading?: boolean }) {
  if (!props.unit || unitLeads(props.unit) !== (props.leading ?? false)) return null;
  if (props.leading) return <Text class="text-[20px] leading-[28px] font-semibold">{props.unit}</Text>;
  return <Text class={cx("font-normal text-muted-foreground", META)}>{unitSuffix(props.unit)}</Text>;
}
