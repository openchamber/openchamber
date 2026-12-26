import { Clipboard, cleanup, signal, View } from "nsh";
import type { JSX } from "nsh";

import { cx } from "./class-names";
import { Icon } from "./icon";
import { rowTooltip } from "./row-tooltip";
import { PRESSED_TABLE_CONTROL, TABLE_CONTROL } from "./markdown-table-actions";

const COPIED_FOR = 2000;

function CodeButton(props: { label: string; class: string; pressed: boolean | undefined; onPress: () => void; children: JSX.Element }) {
  return (
    <View
      role="button"
      accessibilityLabel={props.label}
      accessibilityState={{ pressed: props.pressed }}
      onPress={props.onPress}
      class={cx("h-6 min-w-6 items-center justify-center rounded-[5px]", props.pressed ? "text-interactive-selection-foreground" : "text-btn-ghost-fg", props.class)}
      tooltip={rowTooltip(props.label)}
    >
      {props.children}
    </View>
  );
}

export type CodeAction = { id: string; label?: string | null; confirmedLabel?: string | null };

export function CodeActions(props: {
  actions: readonly CodeAction[];
  class: string;
  wrap: boolean;
  code: () => string;
  icon?: (action: CodeAction) => JSX.Element;
  onAction: (id: string) => void;
}) {
  const copied = signal(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let gone = false;
  cleanup(() => {
    gone = true;
    clearTimeout(timer);
  });
  const copy = async () => {
    const result = await Clipboard.writeText(props.code());
    if (gone || result === "failed") return;
    clearTimeout(timer);
    copied.set(true);
    timer = setTimeout(() => copied.set(false), COPIED_FOR);
  };
  const press = (id: string) => {
    if (id === "copy") void copy();
    props.onAction(id);
  };
  return (
    <>
      {props.actions.map((action) => {
        const isCopy = action.id === "copy";
        return (
          <CodeButton
            label={(isCopy && copied() ? action.confirmedLabel : undefined) ?? action.label ?? action.id}
            class={props.class}
            pressed={action.id === "wrap" ? props.wrap : undefined}
            onPress={() => press(action.id)}
          >
            {isCopy ? <Icon name={copied() ? "check" : "file-copy"} class="size-3.5" /> : props.icon?.(action) ?? <Icon name="text-wrap" class="size-3.5" />}
          </CodeButton>
        );
      })}
    </>
  );
}

export const disclosureIcon = () => <Icon name="arrow-right-s" class="size-3.5" />;

export function ExpandTable(props: { expanded: boolean; label: string; onPress: () => void }) {
  return (
    <View
      role="button"
      accessibilityLabel={props.label}
      accessibilityState={{ pressed: props.expanded }}
      onPress={props.onPress}
      class={`${TABLE_CONTROL} ${props.expanded ? PRESSED_TABLE_CONTROL : "text-btn-ghost-fg hover:bg-btn-ghost-bg-hover"}`}
      tooltip={rowTooltip(props.label)}
    >
      <Icon name="expand-horizontal" class="size-3.5" />
    </View>
  );
}
