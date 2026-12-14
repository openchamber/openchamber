import { signal, Text, View } from "nsh";
import type { GuestModelRef } from "@openchamber/sdk";

import { useGuestsStore } from "@/lib/guests/store";
import { selectProvidersForDirectory, useConfigStore } from "@/stores/useConfigStore";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./dialog/dialog";
import { Icon } from "./icon";
import { MobileOverlayPanel } from "./mobile-overlay-panel/mobile-overlay-panel";
import { ModelPickerList } from "./model-picker-list";
import type { ModelPickerEntry } from "./model-picker-list";
import { Spinner } from "./spinner";

export type GuestModelPickRequest = {
  guestId: string;
  directory: string | null;
  current: GuestModelRef | null;
  settle: (model: GuestModelRef | null) => void;
};

export type GuestModelPickerProps = {
  request?: GuestModelPickRequest | null;
  loadFailed?: boolean;
  readiness?: { isReady: boolean; isUnavailable: boolean };
  favoriteModels?: readonly ModelPickerEntry[];
  recentModels?: readonly ModelPickerEntry[];
  deviceIsMobile?: boolean;
  testID?: string;
};

const NOT_READY = { isReady: false, isUnavailable: false };

export function GuestModelPicker(props: GuestModelPickerProps) {
  const searchQuery = signal("");
  const guests = select(useGuestsStore, (state) => state.guests);
  const config = select(useConfigStore, (state) => state);
  const hiddenModels = select(useUIStore, (state) => state.hiddenModels);
  const providerOrder = select(useUIStore, (state) => state.providerOrder);
  const isMobile = select(useUIStore, (state) => state.isMobile);
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);

  const labels = () => ({
    searchPlaceholder: t("settings.agents.modelSelector.searchPlaceholder"),
    list: t("chat.modelControls.modelListAria"),
    noResults: t("settings.agents.modelSelector.state.noModelsFound"),
    favorites: t("settings.agents.modelSelector.section.favorites"),
    recent: t("settings.agents.modelSelector.section.recent"),
    keyboardHint: t("settings.agents.modelSelector.keyboardHints"),
    favorite: t("settings.agents.modelSelector.actions.favorite"),
    unfavorite: t("settings.agents.modelSelector.actions.unfavorite"),
    provider: t("chat.modelControls.provider"),
    capabilities: t("chat.modelControls.capabilities"),
    capabilityToolCalling: t("chat.modelControls.capability.toolCalling"),
    capabilityReasoning: t("chat.modelControls.capability.reasoning"),
    input: t("chat.modelControls.input"),
    output: t("chat.modelControls.output"),
    costPerMillion: t("chat.modelControls.costPerMillion"),
  });

  return () => {
    const request = props.request;
    if (!request) return null;
    const guestName = guests().find((entry) => entry.id === request.guestId)?.name ?? request.guestId;
    const providers = selectProvidersForDirectory(config(), request.directory ?? undefined);
    const readiness = props.readiness ?? NOT_READY;
    const isUnavailable = readiness.isUnavailable || props.loadFailed === true;
    const sheet = isMobile() || props.deviceIsMobile === true;
    const cancel = () => request.settle(null);
    const title = t("settings.agents.modelSelector.title");
    const ui = () => useUIStore.getState();

    const picker = !readiness.isReady ? (
      <View
        testID={part("state")}
        accessibilityLiveRegion="polite"
        class="flex-row items-center gap-2 px-4 py-6 text-[12.5px] leading-[18px] text-muted-foreground"
      >
        {isUnavailable ? <Icon name="error-warning" class="size-4" /> : <Spinner class="size-4" />}
        <Text>{isUnavailable ? t("common.unavailable") : t("common.loading")}</Text>
      </View>
    ) : (
      <ModelPickerList
        testID={part("list")}
        providers={providers}
        providerOrder={providerOrder()}
        favoriteModels={props.favoriteModels ?? []}
        recentModels={props.recentModels ?? []}
        searchQuery={searchQuery()}
        onSearchQueryChange={(value: string) => searchQuery.set(value)}
        onSelect={(entry: ModelPickerEntry) => request.settle({ providerID: entry.providerID, modelID: entry.modelID })}
        labels={labels()}
        selectedModel={request.current}
        hiddenModels={hiddenModels()}
        onEscape={cancel}
        isFavorite={(entry: ModelPickerEntry) => ui().isFavoriteModel(entry.providerID, entry.modelID)}
        onToggleFavorite={(entry: ModelPickerEntry) => ui().toggleFavoriteModel(entry.providerID, entry.modelID)}
        autoFocus={sheet ? false : undefined}
        maxHeightClassName={sheet ? "min-h-0 flex-1" : undefined}
        providersStartCollapsed={sheet ? true : undefined}
        sheetCaptions={sheet ? true : undefined}
        tooltipsEnabled={sheet ? false : undefined}
        showKeyboardHints={sheet ? false : undefined}
        sectionRail={sheet ? undefined : true}
        stickyHeaders={sheet ? undefined : false}
        onReorderProvider={sheet ? undefined : (order: string[]) => ui().setProviderOrder(order)}
        reorderProviderTitle={sheet ? undefined : t("chat.modelControls.reorderProviderTitle")}
      />
    );

    if (sheet) {
      return (
        <MobileOverlayPanel
          testID={props.testID}
          open
          onClose={cancel}
          title={title}
          subheader={<Text testID={part("guest")} class="truncate px-2 text-[12.5px] leading-[18px] text-muted-foreground">{guestName}</Text>}
          scrollContent={false}
        >
          {picker}
        </MobileOverlayPanel>
      );
    }

    return (
      <Dialog open onOpenChange={(next) => { if (!next) cancel(); }}>
        <DialogContent testID={props.testID} class="max-w-[424px] gap-0 overflow-hidden p-0">
          <DialogHeader class="px-4 pt-4 pb-2">
            <DialogTitle testID={part("title")}>{title}</DialogTitle>
            <DialogDescription testID={part("guest")} class="truncate">{guestName}</DialogDescription>
          </DialogHeader>
          {picker}
        </DialogContent>
      </Dialog>
    );
  };
}
