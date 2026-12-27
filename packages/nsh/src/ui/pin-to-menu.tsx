import { computed, Text } from "nsh";
import type { Component, JSX } from "nsh";

import { DEFAULT_PIN_LIST, type SidebarPinList } from "@/lib/sidebarSections";
import { dominantTextDirection } from "@/lib/i18n/textDirection";

import { t } from "../lib/i18n";
import { Icon } from "./icon";

type SlotProps = { className?: string; testID?: string; children?: JSX.Element };

export type PinToMenuSlots = {
  Item: Component<SlotProps & { accessibilityLabel: string; onClick: () => void }>;
  Separator: Component<{ testID?: string }>;
  Sub: Component<{ trigger: JSX.Element; children?: JSX.Element }>;
  SubTrigger: Component<SlotProps & { accessibilityLabel: string }>;
  SubContent: Component<SlotProps>;
};

export type PinToMenuProps = {
  slots: PinToMenuSlots;
  current: string | null;
  onPin: (list: string | null) => void;
  onUnpin: () => void;
  triggerClassName?: string;
  itemClassName?: string;
  pinLists?: readonly SidebarPinList[];
  canCreateList?: boolean;
  requestNewPinList?: (pin: (listId: string) => void) => void;
  testID?: string;
};

export function PinToMenu(props: PinToMenuProps) {
  const { Item, Separator, Sub, SubTrigger, SubContent } = props.slots;
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const iconClass = (className?: string) => `size-3.5${className?.includes("[&>svg]:me-1") ? " me-1" : ""}`;
  const check = () => <Icon name="check" testID={id("check")} class={`ms-auto text-primary ${iconClass(props.itemClassName)}`} />;
  const pin = (list: string) => {
    if (props.current !== list) props.onPin(list === DEFAULT_PIN_LIST ? null : list);
  };
  const isPinned = computed(() => Boolean(props.current));
  const canCreateList = computed(() => props.canCreateList ?? true);
  const label = () => t("sessions.sidebar.pinTo.label");
  const pinned = () => t("sessions.sidebar.activity.pinnedTitle");
  const create = () => t("sessions.sidebar.pinTo.newList");
  const unpin = () => t("sessions.sidebar.session.menu.unpin");
  return (
    <Sub trigger={
      <SubTrigger testID={props.testID} className={props.triggerClassName} accessibilityLabel={label()}>
        <Icon name="pushpin" class={`text-muted-foreground ${iconClass(props.triggerClassName)}`} />
        <Text>{label()}</Text>
      </SubTrigger>
    }>
      <SubContent className="min-w-[180px]">
        <Item testID={id("default")} className={props.itemClassName} accessibilityLabel={pinned()} onClick={() => pin(DEFAULT_PIN_LIST)}>
          <Text class="min-w-0 shrink truncate">{pinned()}</Text>
          {props.current === DEFAULT_PIN_LIST ? check() : null}
        </Item>
        <Each of={props.pinLists ?? []} key={(list) => list.id}>{(list) => (
          <Item testID={id(`list-${list().id}`)} className={props.itemClassName} accessibilityLabel={list().name} onClick={() => pin(list().id)}>
            <Text class="min-w-0 shrink truncate" style={{ direction: dominantTextDirection(list().name.match(/\p{L}/u)?.[0]) }}>{list().name}</Text>
            {props.current === list().id ? check() : null}
          </Item>
        )}</Each>
        {canCreateList() ? <>
          <Separator testID={id("separator")} />
          <Item testID={id("new")} className={props.itemClassName} accessibilityLabel={create()} onClick={() => props.requestNewPinList?.((list) => props.onPin(list))}>
            <Icon name="add" class={`text-muted-foreground ${iconClass(props.itemClassName)}`} />
            <Text>{create()}</Text>
          </Item>
        </> : null}
        {isPinned() ? (
          <Item testID={id("unpin")} className={props.itemClassName} accessibilityLabel={unpin()} onClick={() => props.onUnpin()}>
            <Icon name="unpin" class={`text-muted-foreground ${iconClass(props.itemClassName)}`} />
            <Text>{unpin()}</Text>
          </Item>
        ) : null}
      </SubContent>
    </Sub>
  );
}
