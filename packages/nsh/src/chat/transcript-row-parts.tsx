import { View } from "nsh";
import type { JSX } from "nsh";

import { Icon, type IconName } from "../ui/icon";
import type { Row } from "./rows";

export type Of<K extends Row["kind"]> = Extract<Row, { kind: K }>;
export function RowGlyph(props: { icon: IconName; art?: JSX.Element; iconClass?: string; open: boolean; expandable: boolean; error?: boolean; class: string }) {
  return (
    <View class={`relative w-3.5 shrink-0 ${props.class}`}>
      <View class={`absolute inset-0 items-center justify-center transition-opacity ${props.error ? "text-status-error" : "text-tools-icon"} ${props.open ? "opacity-0" : props.expandable ? "group-hover/tool:opacity-0" : ""}`}>
        <If when={props.art} else={<Icon name={props.icon} class={props.iconClass ?? "size-3.5"} />}>{props.art}</If>
      </View>
      <If when={props.expandable}>
        <View class={`absolute inset-0 items-center justify-center text-foreground/90 transition-opacity ${props.open ? "opacity-100" : "opacity-0 group-hover/tool:opacity-100"}`}>
          <Icon name={props.open ? "arrow-down-s" : "arrow-right-s"} class="size-3.5" />
        </View>
      </If>
    </View>
  );
}

export const indent = (depth: number) => ({ paddingLeft: depth * 20 });

export function Guides(props: { depth: () => number }) {
  return (
    <If when={props.depth() > 0}>
      <View class="absolute top-0 bottom-0 left-0 flex-row" style={{ width: props.depth() * 20 }}>
        <View class="ml-2 w-px bg-tools-border" />
      </View>
    </If>
  );
}
