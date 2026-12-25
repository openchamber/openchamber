import { signal, Text, View } from "nsh";

import { Button } from "./button";
import { Command } from "./command";
import type { CommandListItem } from "./command";
import { DropdownMenu } from "./dropdown-menu/dropdown-menu";
import { DropdownTrigger } from "./dropdown-trigger/dropdown-trigger";
import { Icon } from "./icon";
import { MobileOverlayPanel } from "./mobile-overlay-panel/mobile-overlay-panel";
import { MobileSheetRow, MobileSheetSearch } from "./mobile-sheet-list/mobile-sheet-list";
import { t } from "../lib/i18n";

export type ConnectableProvider = {
  id: string;
  name: string;
};

export type CanonicalProviderPickerProps = {
  value: string;
  providers: readonly ConnectableProvider[];
  loading: boolean;
  disabled: boolean;
  onSelect: (providerID: string) => void;
  isMobile?: boolean;
  testID?: string;
};

const NONE_VALUE = "";
const NONE_ITEM = "__none__";

const itemID = (providerID: string) => providerID || NONE_ITEM;

export function CanonicalProviderPicker(props: CanonicalProviderPickerProps) {
  const open = signal(false);
  const query = signal("");
  const anchorWidth = signal(0);

  const label = () => t("settings.providers.page.custom.field.canonical.label");
  const noneLabel = () => t("settings.providers.page.custom.field.canonical.none");
  const searchPlaceholder = () => t("settings.providers.page.custom.field.canonical.search");

  const needle = () => query().trim().toLocaleLowerCase();
  const matching = () => {
    const search = needle();
    return search
      ? props.providers.filter((provider) => provider.name.toLocaleLowerCase().includes(search) || provider.id.toLocaleLowerCase().includes(search))
      : props.providers;
  };
  const rows = (): readonly ConnectableProvider[] => (needle() ? matching() : [{ id: NONE_VALUE, name: noneLabel() }, ...matching()]);

  const changeOpen = (next: boolean) => {
    open.set(next);
    if (!next) query.set("");
  };
  const choose = (providerID: string) => {
    props.onSelect(providerID);
    changeOpen(false);
  };

  const status = () =>
    rows().length === 0
      ? props.loading
        ? t("settings.providers.page.custom.field.canonical.loading")
        : t("settings.providers.page.custom.field.canonical.noMatch")
      : null;
  const listHeight = () => (status() ? 100 : Math.min(384, 32 + rows().length * 30));
  const selectedName = () => (props.value ? (props.providers.find((provider) => provider.id === props.value)?.name ?? props.value) : noneLabel());
  const partID = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const triggerLabel = () => (
    <Text testID={partID("label")} class={`truncate ${props.value ? "text-foreground" : "text-muted-foreground"}`}>
      {selectedName()}
    </Text>
  );

  return () =>
    props.isMobile ? (
      <>
        <Button
          testID={props.testID}
          variant="outline"
          size="sm"
          accessibilityLabel={label()}
          onPress={() => changeOpen(true)}
          disabled={props.disabled}
          class="h-9 w-full justify-between"
        >
          {triggerLabel()}
          <Icon name="arrow-down-s" class="h-4 w-4 text-muted-foreground" />
        </Button>
        <MobileOverlayPanel
          testID={partID("sheet")}
          open={open()}
          title={label()}
          onClose={() => changeOpen(false)}
          subheader={<MobileSheetSearch testID={partID("search")} value={query()} onChange={(next) => query.set(next)} placeholder={searchPlaceholder()} />}
        >
          {status() ? (
            <Text testID={partID("status")} class="px-2 py-8 text-center text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
              {status()}
            </Text>
          ) : (
            rows().map((provider) => (
              <MobileSheetRow
                testID={partID(`row-${itemID(provider.id)}`)}
                selected={props.value === provider.id}
                onPress={() => choose(provider.id)}
                label={provider.name}
              />
            ))
          )}
        </MobileOverlayPanel>
      </>
    ) : (
      <View class="w-full max-w-full" onLayout={(event) => anchorWidth.set(event.bounds.size.width)}>
        <DropdownMenu
          testID={partID("content")}
          portalToBody
          open={open()}
          onOpenChange={(next) => changeOpen(next)}
          align="start"
          sideOffset={6}
          contentClass={`flex max-h-[384px] min-w-[16rem] flex-col overflow-hidden p-0 ${anchorWidth() > 0 ? `w-[${anchorWidth()}px]` : ""}`}
          trigger={
            <DropdownTrigger
              testID={props.testID}
              accessibilityLabel={label()}
              expanded={open()}
              disabled={props.disabled}
              class="w-full max-w-full"
            >
              {triggerLabel()}
            </DropdownTrigger>
          }
        >
          <View class="min-h-0 w-full shrink flex-col" style={{ height: listHeight() }}>
            <Command
              testID={partID("command")}
              autoFocus
              shouldFilter={false}
              accessibilityLabel={searchPlaceholder()}
              items={status() ? [] : rows().map((provider): CommandListItem => ({ id: itemID(provider.id), label: provider.name }))}
              query={query()}
              onQueryChange={(next) => query.set(next)}
              placeholder={searchPlaceholder()}
              empty={status() ?? ""}
              onCancel={() => changeOpen(false)}
              onSelect={(id) => choose(id === NONE_ITEM ? NONE_VALUE : id)}
              renderItem={(item) => <Text testID={partID(`command-${item.id}-label`)} class="truncate">{item.label}</Text>}
            />
          </View>
        </DropdownMenu>
      </View>
    );
}
