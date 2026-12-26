import { host, signal, Text, View } from "nsh";
import { t as catalogText } from "nsh/i18n";

import { t } from "../../src/lib/i18n";
import { ContextMenu } from "../../src/ui/context-menu";
import { DropdownMenu } from "../../src/ui/dropdown-menu/dropdown-menu";
import { Icon } from "../../src/ui/icon";
import { contextSessionMenuSlots, dropdownSessionMenuSlots } from "../../src/ui/session-menu-slots";
import {
  sessionMenuSlotsColumnWidth,
  sessionMenuSlotsFrameHeight,
  sessionMenuSlotsLabels as labels,
  sessionMenuSlotsStates,
} from "../../src/ui/session-menu-slots.states";
import type { SessionMenuSlotsState } from "../../src/ui/session-menu-slots.states";
import { loadEngineLocale } from "../engine-locale";
import { probe } from "../probe";

function MenuItems({ state }: { state: SessionMenuSlotsState }) {
  const { Item, Separator, Sub, SubTrigger, SubContent } =
    state.kind === "context" ? contextSessionMenuSlots : dropdownSessionMenuSlots;
  const id = (part: string) => `${state.id}-${part}`;
  const phrase = (key: typeof labels[keyof typeof labels]) =>
    state.localized ? catalogText(key, { locale: "uk" }) : t(key);
  return (
    <>
      <Item testID={id("rename")} onClick={probe(id("rename"))}><Text>{phrase(state.localized ? labels.long : labels.rename)}</Text></Item>
      <Item
        testID={id("copy")}
        disabled={state.itemDisabled}
        closeOnClick={false}
        onClick={probe(id("copy"))}
      >
        <Text>{phrase(labels.copy)}</Text>
      </Item>
      <Separator testID={id("separator")} />
      <Sub defaultOpen={state.subOpen} onOpenChange={(open) => probe(id(open ? "sub-opened" : "sub-closed"))()}>
        <SubTrigger testID={id("sub")} disabled={state.subDisabled}>
          <Icon name="folder" class="size-4 text-muted-foreground" />
          <Text>{phrase(labels.sub)}</Text>
        </SubTrigger>
        <SubContent>
          <Item testID={id("inner")} onClick={probe(id("inner"))}><Text>{phrase(labels.inner)}</Text></Item>
          <Item testID={id("inner-next")} onClick={probe(id("inner-next"))}><Text>{phrase(labels.innerNext)}</Text></Item>
        </SubContent>
      </Sub>
    </>
  );
}

const TRIGGER_CLASS = "h-7 w-[132px] items-center justify-center rounded-lg bg-muted/30 hover:bg-interactive-hover focus-visible:bg-interactive-hover";
const TRIGGER_TEXT = "text-[13.5px] leading-[20px]";

function MenuState({ state }: { state: SessionMenuSlotsState }) {
  const open = signal(state.kind === "dropdown" && state.open === true);
  const onOpenChange = (next: boolean) => {
    open.set(next);
    probe(`${state.id}-${next ? "opened" : "closed"}`)();
  };
  const title = () => state.localized ? catalogText(labels.trigger, { locale: "uk" }) : t(labels.trigger);
  return (
    <View testID={state.id} class="items-start" style={{ width: state.width, height: sessionMenuSlotsFrameHeight, direction: state.direction }}>
      {state.kind === "context" ? (
        <ContextMenu
          open={open()}
          onOpenChange={onOpenChange}
          triggerClass={TRIGGER_CLASS}
          triggerFocusable
          triggerTestID={`${state.id}-trigger`}
          trigger={<Text class={TRIGGER_TEXT}>{title()}</Text>}
        >
          <MenuItems state={state} />
        </ContextMenu>
      ) : (
        <DropdownMenu
          align="start"
          open={state.open || open()}
          onOpenChange={onOpenChange}
          trigger={
            <View testID={`${state.id}-trigger`} role="button" focusable accessibilityLabel={title()} class={TRIGGER_CLASS}>
              <Text class={TRIGGER_TEXT}>{title()}</Text>
            </View>
          }
        >
          <MenuItems state={state} />
        </DropdownMenu>
      )}
    </View>
  );
}

export function SessionMenuSlotsFixture() {
  const selected = sessionMenuSlotsStates.find(({ id }) => id === host.params.state);
  const ready = signal(false);
  if (!selected || selected.localized) void loadEngineLocale("uk").then(() => ready.set(true));
  return (
    <View testID="fixture" class="self-start flex-row flex-wrap bg-background p-4 text-foreground antialiased" style={{ width: 2 * sessionMenuSlotsColumnWidth + 32 }}>
      {(selected ? [selected] : sessionMenuSlotsStates).map((state) => (
        <View style={{ width: sessionMenuSlotsColumnWidth }}>
          {!state.localized || ready() ? <MenuState state={state} /> : null}
        </View>
      ))}
    </View>
  );
}
