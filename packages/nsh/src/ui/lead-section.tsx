import { signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import { currentIntlLocale, t } from "../lib/i18n";
import { NumberFormat } from "../lib/i18n/intl";
import { cx } from "./class-names";
import { Icon } from "./icon";

export const LEAD_META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[14px] max-[1025px]:pointer-coarse:leading-[20px]";
export const LEAD_MICRO = "text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[13px] max-[1025px]:pointer-coarse:leading-[18px]";
export const LEAD_LABEL = "text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[14px]";
export const AUTO = { writingDirection: "auto" } as const;

const SECTIONS = {
  completed: { title: "chat.todo.completed", icon: "checkbox-circle" },
  decisions: { title: "lead.decisions", icon: "bookmark" },
  goal: { title: "sessions.sidebar.sections.link.goal", icon: "target" },
  sources: { title: "lead.sources", icon: "file" },
} as const;

export function LeadSection(props: {
  kind: keyof typeof SECTIONS;
  count?: number;
  more?: boolean;
  children: () => JSX.Element;
  testID?: string;
}) {
  const expanded = signal(false);
  const section = () => SECTIONS[props.kind];
  const count = () => (props.count === undefined ? null : `${new NumberFormat(currentIntlLocale(), {}).format(props.count)}${props.more ? "+" : ""}`);
  return (
    <View testID={props.testID}>
      <View
        testID={props.testID ? `${props.testID}-toggle` : undefined}
        role="button"
        accessibilityLabel={t(section().title)}
        accessibilityState={{ expanded: expanded() }}
        onPress={() => expanded.set(!expanded())}
        class="min-h-[2.55rem] w-full flex-row items-center gap-2 rounded-md px-2 hover:bg-interactive-hover/50 focus-visible:bg-interactive-hover/50 pointer-coarse:min-h-11"
      >
        <Icon name={section().icon} class="size-4 shrink-0 text-muted-foreground" />
        <Text class={cx(LEAD_META, "font-semibold text-foreground")}>{t(section().title)}</Text>
        <If when={count()}>
          {(value) => <Text class={cx(LEAD_MICRO, "rounded-full bg-tile-inset px-1.5 py-0.5 tabular-nums text-muted-foreground")}>{value()}</Text>}
        </If>
        <View class="flex-1" />
        <Icon name={expanded() ? "arrow-down-s" : "arrow-right-s"} class={cx("size-4 shrink-0 text-muted-foreground", !expanded() && "rtl:rotate-180")} />
      </View>
      <If when={expanded()}>
        <View class="pb-2">{props.children()}</View>
      </If>
    </View>
  );
}
