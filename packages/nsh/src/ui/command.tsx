import { cleanup, keymap, signal, Text, View } from "nsh";
import type { JSX } from "nsh";
import { Command as BaseCommand } from "nsh/base";
import type { CommandRef } from "nsh/base";

import { filterAndSort } from "./command-score";
import { dialogTextField } from "./dialog/focus-scope";
import { DROPDOWN_NAVIGATION_KEYS } from "./dropdown-menu/dropdown-navigation";
import { Icon } from "./icon";

export type CommandListItem = {
  id: string;
  label: string;
  group?: string;
  keywords?: string[];
  shortcut?: string;
  disabled?: boolean;
  checked?: boolean;
};

export type CommandProps = {
  items: CommandListItem[];
  placeholder?: string;
  empty?: string;
  emptyClass?: string;
  query?: string;
  defaultQuery?: string;
  onQueryChange?: (query: string) => void;
  onSelect?: (id: string) => void;
  onHighlightChange?: (id: string | null) => void;
  onCancel?: () => void;
  shouldFilter?: boolean;
  loop?: boolean;
  autoFocus?: boolean;
  leading?: JSX.Element;
  trailing?: JSX.Element;
  renderItem?: (item: CommandListItem) => JSX.Element;
  itemClass?: (item: CommandListItem) => string | undefined;
  accessibilityLabel?: string;
  class?: string;
  searchBarClass?: string;
  searchClass?: string;
  listClass?: string;
  separatorClass?: string;
  groupClass?: string;
  groupHeadingClass?: string;
  separator?: boolean;
  renderGroup?: (heading: string) => JSX.Element;
  searchAtBottom?: boolean;
  fitContent?: boolean;
  leavesKeys?: readonly string[];
  testID?: string;
  ref?: (ref: CommandRef) => void;
};

const ITEM_CONTENT =
  "flex-1 flex-row items-center gap-2 rounded-[9px] px-2 py-1.5 text-[12.5px] leading-[18px] group-hover:bg-interactive-hover group-focus:bg-interactive-selection group-focus:text-interactive-selection-foreground";

export function Command(props: CommandProps) {
  const own = signal(props.defaultQuery ?? "");
  const query = () => props.query ?? own();
  const byId = () => new Map(props.items.map((item) => [item.id, item]));
  const shown = () => (props.shouldFilter === false ? props.items : filterAndSort(props.items, query()));
  let host: CommandRef | undefined;
  // Its search field is a text field of the dialog it is in (React's CommandInput).
  const registerField = dialogTextField();
  let highlighted: string | null = null;
  let ahead = false;
  let bindings: (() => void)[] = [];
  const release = () => { bindings.splice(0).forEach(remove => remove()); };
  cleanup(release);
  const navigate = (key: "home" | "end" | "up" | "down") => {
    const rows = shown().filter(item => !item.disabled);
    if (!rows.length) return;
    const last = rows.length - 1;
    const index = Math.max(0, rows.findIndex(item => item.id === highlighted));
    const adjacent = index + (key === "down" ? 1 : -1);
    const target = key === "home" ? 0 : key === "end" ? last
      : props.loop ? (adjacent + rows.length) % rows.length
      : Math.min(last, Math.max(0, adjacent));
    if (!host) return;
    if (highlighted === null) ahead = target !== 0;
    highlighted = rows[target].id;
    host.highlight(highlighted);
  };
  const bind = () => {
    if (bindings.length) return;
    const options = { when: "always", forFocus: true, overFocused: true, repeat: true } as const;
    for (const key of ["up", "down", "home", "end"] as const) {
      bindings.push(keymap.bind(key, () => navigate(key), options));
    }
    for (const [key, direction] of Object.entries(DROPDOWN_NAVIGATION_KEYS)) {
      if (props.leavesKeys?.includes(key)) continue;
      bindings.push(keymap.bind(key, () => navigate(direction), options));
    }
    bindings.push(keymap.bind("escape", () => props.onCancel?.(), options));
  };
  const rowID = (id: string) => (props.testID ? `${props.testID}-${id}` : undefined);
  return (
    <View class={props.fitContent ? "w-full min-h-0" : "w-full h-full min-h-0 flex-1"} onFocusIn={bind} onFocusOut={release}>
    <BaseCommand
      ref={node => { host = node; registerField(node); props.ref?.(node); }}
      testID={props.testID ? `${props.testID}-root` : undefined}
      items={shown().map((item) => ({
        id: item.id,
        label: item.label,
        group: item.group,
        disabled: item.disabled,
        checked: item.checked,
      }))}
      query={query()}
      filterable={false}
      placeholder={props.placeholder}
      autoFocus={props.autoFocus}
      accessibilityLabel={props.accessibilityLabel}
      onQueryChange={({ query: next }) => {
        highlighted = null;
        ahead = false;
        if (props.query === undefined) own.set(next);
        props.onQueryChange?.(next);
      }}
      onSelect={({ id }) => props.onSelect?.(id)}
      onHighlightChange={event => {
        const outdated = ahead && event.highlighted !== highlighted;
        ahead = false;
        if (!outdated) highlighted = event.highlighted;
        props.onHighlightChange?.(event.highlighted);
      }}
      onCancel={() => props.onCancel?.()}
      class={`w-full ${props.fitContent ? "" : "h-full flex-1"} ${props.searchAtBottom ? "flex-col-reverse" : "flex-col"} overflow-hidden rounded-[12px] text-surface-elevated-foreground ${props.class ?? ""}`}
      searchBarClass={`${props.searchBarClass ?? "h-8"} flex-row items-center gap-2 ${props.searchAtBottom ? "border-t" : "border-b"} border-border px-3`}
      searchPrefix={props.leading ?? <Icon name="search" class="size-4 opacity-50" />}
      searchSuffix={props.trailing}
      searchClass={`min-w-0 flex-1 rounded-[9px] bg-transparent placeholder:text-muted-foreground disabled:opacity-50 ${props.searchClass ?? "h-8 py-2 text-[12.5px] leading-[18px]"}`}
      listClass={`${shown().length === 0 ? "h-0" : props.fitContent ? "" : shown().some((item) => item.group) ? "flex-1 pl-1 pr-2.5 pb-1" : "flex-1 pr-1.5"} min-h-0 ${props.listClass ?? ""}`}
      groupClass={props.groupClass ?? "mt-1"}
      separator={props.separator}
      renderGroup={(group) => props.renderGroup ? props.renderGroup(group.heading) : (
        <View
          testID={props.testID ? `${props.testID}-group-${group.heading}` : undefined}
          class={props.groupHeadingClass ?? "px-2 py-1.5 text-[16px] leading-[24px] font-medium text-muted-foreground"}
        >
          <Text>{group.heading}</Text>
        </View>
      )}
      separatorClass={props.separatorClass ?? "mt-1 -ml-2 -mr-2 h-px bg-border"}
      itemClass="group flex-row text-foreground disabled:opacity-50"
      empty={
        <Text
          testID={props.testID ? `${props.testID}-empty` : undefined}
          class={`mr-1.5 py-6 text-center text-[13.5px] leading-[20px]${props.emptyClass ? ` ${props.emptyClass}` : ""}`}
        >
          {props.empty ?? ""}
        </Text>
      }
      renderItem={(entry) => {
        const item = byId().get(entry.id);
        const itemExtra = item && props.itemClass ? props.itemClass(item) : undefined;
        return (
          <View testID={rowID(entry.id)} class={itemExtra ? `${ITEM_CONTENT} ${itemExtra}` : ITEM_CONTENT}>
            {item && props.renderItem ? (
              props.renderItem(item)
            ) : (
              <>
                <Text testID={props.testID ? `${props.testID}-${entry.id}-label` : undefined}>{entry.label}</Text>
                {item?.shortcut ? (
                  <Text
                    testID={props.testID ? `${props.testID}-${entry.id}-shortcut` : undefined}
                    class="ms-auto shrink-0 whitespace-nowrap text-muted-foreground"
                  >
                    {item.shortcut}
                  </Text>
                ) : null}
              </>
            )}
          </View>
        );
      }}
    />
    </View>
  );
}
