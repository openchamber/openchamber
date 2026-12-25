import { Text, View, type JSX } from "nsh";

import { formatEffortLabel } from "@/components/chat/mobileControlsUtils";
import type { ModelPickerEntry } from "@/components/model-picker/ModelPickerList";
import { agentLabel } from "@/lib/agentLabel";
import { mergeModelMetadataWithLiveModel } from "@/lib/modelMetadata";
import type { Agent } from "@/lib/opencode/model";
import { isAutoModel } from "@/lib/routing/autoModel";
import { useConfigStore } from "@/stores/useConfigStore";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { snapshot } from "../state/bind";
import { Button } from "./button";
import { cx } from "./class-names";
import { Icon } from "./icon";
import { MobileOverlayPanel, overlayContentMaxHeight } from "./mobile-overlay-panel/mobile-overlay-panel";
import { MobileSheetRow, MobileSheetSection } from "./mobile-sheet-list/mobile-sheet-list";
import { capabilityIcons, MOBILE_PICKER_CHROME, modalityIcons, NO_ENTRIES, NO_HIDDEN, type ModelControlsProps } from "./model-controls-model";
import { AgentDetails, AgentFavoriteToggle, IconBadge, MetaRow } from "./model-controls-parts";
import type { ModelControlsState } from "./model-controls-state";
import { formatDate, formatKnowledge, formatTokens } from "./model-controls.format";
import { ModelPickerCardBody, ModelPickerList } from "./model-picker-list";

export function createMobilePanels(controls: ModelControlsState, props: ModelControlsProps) {
  const {
    isCompact, activeMobilePanel, closeMobilePanel, providers, providerOrder, mobileModelQuery, selectModel, modelPickerLabels,
    selectedModel, autoEntry, selection, mobileDetailsEntry, modelDisplayName, currentProviderId, currentModelId, variantOptions,
    variantFor, part, selectableAgents, isFavoriteAgent, uiAgentName, selectAgent, mobileTooltipOpen, currentMetadata,
    currentModelDisplayName, providerDisplayName, currentAgent,
  } = controls;

  const mobileModelPanel = () =>
    isCompact() ? (
      <MobileOverlayPanel open={activeMobilePanel() === "model"} onClose={closeMobilePanel} title={t("chat.modelControls.selectModel")} scrollContent={false}>
        <ModelPickerList
          providers={providers()}
          providerOrder={providerOrder()}
          favoriteModels={props.favoriteModels ?? NO_ENTRIES}
          recentModels={props.recentModels ?? NO_ENTRIES}
          hiddenModels={props.hiddenModels ?? NO_HIDDEN}
          space={props.space ?? null}
          searchQuery={mobileModelQuery()}
          onSearchQueryChange={(query: string) => mobileModelQuery.set(query)}
          onSelect={(entry: ModelPickerEntry) => selectModel(entry.providerID, entry.modelID, { applyVariant: false })}
          labels={modelPickerLabels()}
          selectedModel={selectedModel()}
          leadingEntry={autoEntry()}
          searchAction={selection() ? null : props.connectProvider ? { ...props.connectProvider, iconOnly: true } : null}
          isFavorite={(entry: ModelPickerEntry) => snapshot(useUIStore).isFavoriteModel(entry.providerID, entry.modelID)}
          onToggleFavorite={(entry: ModelPickerEntry) => snapshot(useUIStore).toggleFavoriteModel(entry.providerID, entry.modelID)}
          onEntryDetails={(entry: ModelPickerEntry) => mobileDetailsEntry.set(entry)}
          providersStartCollapsed
          sheetCaptions
          autoFocus={false}
          tooltipsEnabled={false}
          maxHeightClassName="min-h-0 flex-1"
          // React's list fills the sheet's content (`flex-1` under `max-h-[min(70vh,520px)]`); the native
          // list takes a height, so it gets what the panel leaves after the content's 8 + 16 padding and the search row.
          maxHeightStyle={{ maxHeight: Math.max(0, overlayContentMaxHeight() - MOBILE_PICKER_CHROME) }}
          showKeyboardHints={false}
          onEscape={() => {
            if (mobileDetailsEntry()) mobileDetailsEntry.set(null);
            else closeMobilePanel();
          }}
        />
      </MobileOverlayPanel>
    ) : null;

  const mobileModelDetails = () => {
    const entry = mobileDetailsEntry();
    if (!isCompact() || !entry) return null;
    const auto = isAutoModel(entry.providerID, entry.modelID);
    const favorite = snapshot(useUIStore).isFavoriteModel(entry.providerID, entry.modelID);
    const metadata = mergeModelMetadataWithLiveModel(entry.providerID, entry.model, snapshot(useConfigStore).getModelMetadata(entry.providerID, entry.modelID));
    const providerName = auto ? null : providers().find((provider) => provider.id === entry.providerID)?.name || entry.providerID;
    return (
      <MobileOverlayPanel
        open
        onClose={() => mobileDetailsEntry.set(null)}
        title={modelDisplayName(entry.model)}
        footer={
          <View class="flex-col gap-2">
            <Button size="lg" class="w-full" label={t("chat.modelControls.useModel")} onPress={() => selectModel(entry.providerID, entry.modelID, { applyVariant: false })} />
            {!auto ? (
              <Button variant="outline" size="lg" class="w-full gap-1.5" onPress={() => snapshot(useUIStore).toggleFavoriteModel(entry.providerID, entry.modelID)}>
                <Icon name={favorite ? "star-fill" : "star"} class={cx("size-4", favorite && "text-primary")} />
                <Text>{favorite ? t("chat.modelControls.removeFromFavorites") : t("chat.modelControls.addToFavorites")}</Text>
              </Button>
            ) : null}
          </View>
        }
      >
        <View class="px-1 py-1">
          <ModelPickerCardBody metadata={metadata} providerName={providerName} labels={modelPickerLabels()} />
        </View>
      </MobileOverlayPanel>
    );
  };

  const mobileVariantPanel = () => {
    if (!isCompact() || !currentProviderId() || !currentModelId()) return null;
    const variants = variantOptions(currentProviderId(), currentModelId());
    if (variants.length === 0) return null;
    const chosen = variantFor(currentProviderId(), currentModelId());
    const choose = (variant: string | undefined) => {
      selectModel(currentProviderId(), currentModelId(), { applyVariant: true, variant });
    };
    return (
      <MobileOverlayPanel open={activeMobilePanel() === "variant"} onClose={closeMobilePanel} title={t("chat.modelControls.thinking")}>
        <MobileSheetRow testID={part("variant-default")} selected={!chosen} onPress={() => choose(undefined)} label={t("chat.modelControls.default")} />
        {variants.map((variant) => (
          <MobileSheetRow testID={part(`variant-${variant}`)} selected={chosen === variant} onPress={() => choose(variant)} label={formatEffortLabel(variant)} />
        ))}
      </MobileOverlayPanel>
    );
  };

  const mobileAgentPanel = () => {
    if (!isCompact()) return null;
    const favorites = selectableAgents().filter(isFavoriteAgent);
    const others = selectableAgents().filter((agent) => !isFavoriteAgent(agent)).sort((a, b) => a.name.localeCompare(b.name));
    const row = (agent: Agent) => (
      <MobileSheetRow
        testID={part(`agent-${agent.name}`)}
        selected={agent.name === uiAgentName()}
        leading={<View class="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: props.agentColor?.(agent.name) }} />}
        action={
          <AgentFavoriteToggle
            class="size-7 pointer-coarse:size-9"
            favorite={isFavoriteAgent(agent)}
            onToggle={() => snapshot(useUIStore).toggleFavoriteAgent(agent.name)}
          />
        }
        onPress={() => selectAgent(agent.name)}
        label={agentLabel(agent, t)}
      />
    );
    return (
      <MobileOverlayPanel open={activeMobilePanel() === "agent"} onClose={closeMobilePanel} title={t("chat.modelControls.selectAgent")} contentMaxHeight={420}>
        {favorites.length > 0 ? (
          <>
            <MobileSheetSection title={t("chat.modelControls.favorites")} hint={t("chat.modelControls.favoriteAgentsTapHint")}>
              {favorites.map(row)}
            </MobileSheetSection>
            {others.length > 0 ? <MobileSheetSection title={t("chat.modelControls.agentsSection")}>{others.map(row)}</MobileSheetSection> : null}
          </>
        ) : (
          others.map(row)
        )}
      </MobileOverlayPanel>
    );
  };

  const tile = (title: string, body: JSX.Element) => (
    <View class="rounded-lg bg-surface-elevated px-3 py-2">
      <Text class="mb-1 text-[12px] leading-[17px] text-muted-foreground">{title}</Text>
      {body}
    </View>
  );

  const mobileModelTooltip = () => {
    if (!isCompact() || mobileTooltipOpen() !== "model") return null;
    const metadata = currentMetadata();
    const capabilities = capabilityIcons(metadata);
    const inputs = modalityIcons(metadata, "input");
    const outputs = modalityIcons(metadata, "output");
    return (
      <MobileOverlayPanel open onClose={() => mobileTooltipOpen.set(null)} title={metadata?.name || currentModelDisplayName()}>
        <View class="flex-col gap-1.5">
          {tile(t("chat.modelControls.provider"), <Text class="text-[12.5px] leading-[18px] font-medium text-foreground">{providerDisplayName()}</Text>)}
          {capabilities.length > 0
            ? tile(t("chat.modelControls.capabilities"), (
              <View class="flex-row flex-wrap gap-1.5">
                {capabilities.map((icon) => (
                  <View class="flex-row items-center gap-1.5">
                    <IconBadge icon={icon.icon} label={icon.label} />
                    <Text class="text-[12.5px] leading-[18px] text-foreground">{icon.label}</Text>
                  </View>
                ))}
              </View>
            ))
            : null}
          {inputs.length > 0 || outputs.length > 0
            ? tile(t("chat.modelControls.modalities"), (
              <View class="flex-col gap-1">
                {inputs.length > 0 ? (
                  <View class="flex-row items-center gap-2">
                    <Text class="w-12 text-[12.5px] leading-[18px] text-muted-foreground">{t("chat.modelControls.input")}</Text>
                    <View class="flex-row gap-1">{inputs.map((icon) => <IconBadge icon={icon.icon} label={`${icon.label} input`} />)}</View>
                  </View>
                ) : null}
                {outputs.length > 0 ? (
                  <View class="flex-row items-center gap-2">
                    <Text class="w-12 text-[12.5px] leading-[18px] text-muted-foreground">{t("chat.modelControls.output")}</Text>
                    <View class="flex-row gap-1">{outputs.map((icon) => <IconBadge icon={icon.icon} label={`${icon.label} output`} />)}</View>
                  </View>
                ) : null}
              </View>
            ))
            : null}
          {tile(t("chat.modelControls.limits"), (
            <View class="flex-col gap-0.5">
              <MetaRow label={t("chat.modelControls.context")} value={formatTokens(metadata?.limit?.context)} />
              <MetaRow label={t("chat.modelControls.output")} value={formatTokens(metadata?.limit?.output)} />
            </View>
          ))}
          {tile(t("chat.modelControls.metadata"), (
            <View class="flex-col gap-0.5">
              <MetaRow label={t("chat.modelControls.knowledge")} value={formatKnowledge(metadata?.knowledge)} />
              <MetaRow label={t("chat.modelControls.release")} value={formatDate(metadata?.release_date)} />
            </View>
          ))}
        </View>
      </MobileOverlayPanel>
    );
  };

  const mobileAgentTooltip = () => {
    const agent = currentAgent();
    if (!isCompact() || mobileTooltipOpen() !== "agent" || !agent) return null;
    return (
      <MobileOverlayPanel open onClose={() => mobileTooltipOpen.set(null)} title={agentLabel(agent, t)}>
        <AgentDetails agent={agent} />
      </MobileOverlayPanel>
    );
  };

  return { mobileModelPanel, mobileModelDetails, mobileVariantPanel, mobileAgentPanel, mobileModelTooltip, mobileAgentTooltip };
}

export type MobilePanels = ReturnType<typeof createMobilePanels>;
