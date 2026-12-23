import { effect, signal, Text, View } from "nsh";
import type { JSX, ViewRef } from "nsh";

import { formatNumberToLocaleString } from "../lib/i18n/intl";
import { localStorage, storageReady } from "../state/storage";
import { Icon } from "./icon";

await storageReady;

export type SidebarGroupProps = {
  label: string;
  count: number;
  storageKey: string;
  defaultExpanded?: boolean;
  children: JSX.Element;
  testID?: string;
};

export function SidebarGroup(props: SidebarGroupProps) {
  const key = () => `opencode:sidebar-group:${props.storageKey}:${props.label}`;
  const stored = localStorage.getItem(key());
  const expanded = signal(stored === null ? (props.defaultExpanded ?? true) : stored === "true");
  const content = signal<ViewRef | null>(null);
  const count = () => formatNumberToLocaleString(props.count, "en", { useGrouping: false });
  const id = (part: string) => props.testID && `${props.testID}-${part}`;

  effect(() => localStorage.setItem(key(), String(expanded())));

  return (
    <View testID={props.testID} class={expanded() && props.count === 0 ? "mb-0.5" : ""}>
      <View
        testID={id("trigger")}
        role="button"
        accessibilityLabel={`${props.label} ${count()}`}
        accessibilityState={{ expanded: expanded() }}
        accessibilityControls={content()}
        onPress={() => expanded.set(!expanded())}
        class="w-full flex-row items-center gap-1 rounded-[7px] px-2 py-1 text-start text-[12px] leading-[16px] font-semibold uppercase tracking-wide text-muted-foreground hover:bg-interactive-hover focus-visible:bg-interactive-hover transition-colors duration-150"
      >
        <Icon
          name="arrow-down-s"
          testID={id("chevron")}
          class={`size-3.5 transition-transform duration-200 ${expanded() ? "rotate-0" : "-rotate-90 rtl:rotate-90"}`}
        />
        <Text testID={id("label")} class="min-w-0 flex-1 truncate">{props.label}</Text>
        <Text testID={id("count")} class="ms-1 shrink-0 tabular-nums opacity-60">{count()}</Text>
      </View>
      <View
        ref={(node) => { content.set(node); }}
        class={`${props.count > 0 ? "mt-0.5" : ""} ms-2 gap-0.5 ps-3 border-s-2 border-interactive-border ${expanded() ? "" : "hidden"}`}
        accessibilityElementsHidden={!expanded()}
      >
        {props.children}
      </View>
    </View>
  );
}
