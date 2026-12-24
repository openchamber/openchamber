import { computed, signal, Text, View } from "nsh";
import type { ViewRef } from "nsh";

import { t } from "../lib/i18n";
import { Command } from "./command";
import type { CommandListItem } from "./command";
import { DropdownMenu } from "./dropdown-menu/dropdown-menu";
import { DropdownTriggerEdges, dropdownTriggerVariants } from "./dropdown-trigger/dropdown-trigger";
import { Icon } from "./icon";
import { MobileOverlayPanel } from "./mobile-overlay-panel/mobile-overlay-panel";
import { MobileSheetRow, MobileSheetSearch } from "./mobile-sheet-list/mobile-sheet-list";
import { SETTINGS_SELECT_ROW_TRIGGER_CLASS } from "./settings-section";

export type LongVoicePickerProps = {
  voices: readonly string[];
  value: string | null;
  onPick: (id: string) => void;
  onPickCustom: () => void;
  triggerRef: (node: ViewRef | null) => void;
  isMobile?: boolean;
  testID?: string;
};

const VOICE_PREFIX = "voice:";
const ITEM_CLASS = "flex-row items-center gap-2 rounded-lg px-2 py-1.5 text-[12.5px] leading-[18px] hover:bg-interactive-hover";

export function LongVoicePicker(props: LongVoicePickerProps) {
  const open = signal(false);
  const query = signal("");

  const matches = computed(() => {
    const needle = query().trim().toLowerCase();
    return needle ? props.voices.filter((id) => id.toLowerCase().includes(needle)) : props.voices;
  });

  const changeQuery = (next: string) => query.set(next);
  const changeOpen = (next: boolean) => {
    open.set(next);
    if (!next) changeQuery("");
  };
  const choose = (id: string) => {
    props.onPick(id);
    changeOpen(false);
  };
  const chooseCustom = () => {
    props.onPickCustom();
    changeOpen(false);
  };

  const label = () => t("settings.voice.page.field.voice");
  const customLabel = () => t("settings.voice.page.field.voiceCustom");
  const searchLabel = () => t("settings.voice.page.voiceList.search");
  const noMatchesLabel = () => t("settings.voice.page.voiceList.noMatches");
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);

  const trigger = () => (
    <View
      testID={part("trigger")}
      ref={(node) => props.triggerRef(node)}
      role="button"
      accessibilityLabel={label()}
      accessibilityState={{ expanded: open() }}
      onPress={props.isMobile ? () => changeOpen(true) : undefined}
      class={`${dropdownTriggerVariants()} ${SETTINGS_SELECT_ROW_TRIGGER_CLASS} shrink-0`}
    >
      <DropdownTriggerEdges />
      <Text testID={part("value")} class="min-w-0 truncate">{props.value ?? customLabel()}</Text>
      <Icon name="arrow-down-s" class="size-4 opacity-50" />
    </View>
  );

  const items = (): CommandListItem[] =>
    matches().map((id) => ({ id: `${VOICE_PREFIX}${id}`, label: id, checked: id === props.value }));

  const mobile = () => (
    <>
      {trigger()}
      <MobileOverlayPanel
        open={open()}
        title={label()}
        onClose={() => changeOpen(false)}
        subheader={<MobileSheetSearch testID={part("search")} value={query()} onChange={changeQuery} placeholder={searchLabel()} />}
        footer={
          <MobileSheetRow testID={part("custom")} selected={props.value === null} onPress={chooseCustom} label={customLabel()} />
        }
      >
        <View>
          {matches().length === 0 ? (
            <Text testID={part("empty")} class="px-2 py-6 text-center text-[12.5px] leading-[18px] text-muted-foreground">
              {noMatchesLabel()}
            </Text>
          ) : null}
          {matches().map((id) => (
            <MobileSheetRow testID={part(`${VOICE_PREFIX}${id}`)} selected={id === props.value} onPress={() => choose(id)} label={id} />
          ))}
        </View>
      </MobileOverlayPanel>
    </>
  );

  const desktop = () => (
    <DropdownMenu
      testID={part("menu")}
      portalToBody
      open={open()}
      onOpenChange={changeOpen}
      align="start"
      contentClass="max-h-96 min-w-64 flex-col overflow-hidden p-0"
      trigger={trigger()}
    >
      <View class="min-h-0 flex-1 flex-col">
        <Command
          testID={part("list")}
          items={items()}
          shouldFilter={false}
          fitContent
          listClass="max-h-[313px] p-1"
          autoFocus
          placeholder={searchLabel()}
          accessibilityLabel={searchLabel()}
          empty={noMatchesLabel()}
          query={query()}
          onQueryChange={changeQuery}
          onCancel={() => changeOpen(false)}
          onSelect={(id) => choose(id.slice(VOICE_PREFIX.length))}
          renderItem={(item) => (
            <>
              <Text class="min-w-0 flex-1 text-start" style={{ direction: "ltr" }}>{item.label}</Text>
              {item.checked ? <Icon name="check" class="size-4 text-muted-foreground" /> : null}
            </>
          )}
        />
        <View class="bg-surface-elevated">
          <View class="h-px bg-border" />
          <View class="p-1">
            <View
              testID={part("custom")}
              role="button"
              accessibilityLabel={customLabel()}
              accessibilityState={{ selected: props.value === null }}
              onPress={chooseCustom}
              class={ITEM_CLASS}
            >
              <Text class="min-w-0 flex-1">{customLabel()}</Text>
              {props.value === null ? <Icon name="check" class="size-4 text-muted-foreground" /> : null}
            </View>
          </View>
        </View>
      </View>
    </DropdownMenu>
  );

  return <>{props.isMobile ? mobile() : desktop()}</>;
}
