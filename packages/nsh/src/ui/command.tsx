import { signal, Text, View } from "nsh";
import type { JSX } from "nsh";
import { Command as BaseCommand } from "nsh/base";
import type { CommandRef } from "nsh/base";

import { filterAndSort } from "./command-score";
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
  query?: string;
  defaultQuery?: string;
  onQueryChange?: (query: string) => void;
  onSelect?: (id: string) => void;
  onHighlightChange?: (id: string | null) => void;
  onCancel?: () => void;
  shouldFilter?: boolean;
  autoFocus?: boolean;
  leading?: JSX.Element;
  trailing?: JSX.Element;
  renderItem?: (item: CommandListItem) => JSX.Element;
  accessibilityLabel?: string;
  class?: string;
  listClass?: string;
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
  const rowID = (id: string) => (props.testID ? `${props.testID}-${id}` : undefined);
  return (
    <BaseCommand
      ref={props.ref}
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
        if (props.query === undefined) own.set(next);
        props.onQueryChange?.(next);
      }}
      onSelect={({ id }) => props.onSelect?.(id)}
      onHighlightChange={({ highlighted }) => props.onHighlightChange?.(highlighted)}
      onCancel={() => props.onCancel?.()}
      class={`h-full w-full flex-1 flex-col overflow-hidden rounded-[12px] text-surface-elevated-foreground ${props.class ?? ""}`}
      searchBarClass="h-8 flex-row items-center gap-2 border-b border-border px-3"
      searchPrefix={props.leading ?? <Icon name="search" class="size-4 opacity-50" />}
      searchSuffix={props.trailing}
      searchClass="h-8 min-w-0 flex-1 rounded-[9px] bg-transparent py-2 text-[12.5px] leading-[18px] placeholder:text-muted-foreground disabled:opacity-50"
      listClass={`${shown().length > 0 ? "flex-1 pl-1 pr-2.5 pb-1" : "h-0"} min-h-0 ${props.listClass ?? ""}`}
      groupClass="mt-1"
      renderGroup={(group) => (
        <View
          testID={props.testID ? `${props.testID}-group-${group.heading}` : undefined}
          class="px-2 py-1.5 text-[16px] leading-[24px] font-medium text-muted-foreground"
        >
          <Text>{group.heading}</Text>
        </View>
      )}
      separatorClass="mt-1 -ml-2 -mr-2 h-px bg-border"
      itemClass="group flex-row text-foreground disabled:opacity-50"
      empty={
        <Text
          testID={props.testID ? `${props.testID}-empty` : undefined}
          class="mr-1.5 py-6 text-center text-[13.5px] leading-[20px]"
        >
          {props.empty ?? ""}
        </Text>
      }
      renderItem={(entry) => {
        const item = byId().get(entry.id);
        return (
          <View testID={rowID(entry.id)} class={ITEM_CONTENT}>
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
  );
}
