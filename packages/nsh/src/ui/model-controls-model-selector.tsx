import { type JSX, Text, View, windowSize } from "nsh";

import { formatEffortLabel } from "@/components/chat/mobileControlsUtils";
import type { ModelPickerEntry } from "@/components/model-picker/ModelPickerList";
import { useUIStore } from "@/stores/useUIStore";

import { direction, t } from "../lib/i18n";
import { snapshot } from "../state/bind";
import { TooltipLabelWithShortcut } from "./action-toolbar/action-toolbar";
import { ArrowsMerge } from "./arrows-merge";
import { cx } from "./class-names";
import { DropdownMenu } from "./dropdown-menu/dropdown-menu";
import { HoverableTooltip } from "./hoverable-tooltip";
import { Icon } from "./icon";
import { MobileModelButton } from "./mobile-model-button";
import { capabilityIcons, LONG_PRESS_MS, modalityIcons, NO_ENTRIES, NO_HIDDEN, type ModelControlsProps } from "./model-controls-model";
import { AgentDetails, IconBadge, MetaRow, ReadinessMark, SectionTitle } from "./model-controls-parts";
import type { ModelControlsState } from "./model-controls-state";
import { formatCost, formatDate, formatKnowledge, formatTokens } from "./model-controls.format";
import { ModelPickerList, type ModelPickerKeyEvent } from "./model-picker-list";
import { ProviderLogo } from "./provider-logo";
import { rowTooltip } from "./row-tooltip";

export function createModelSelector(controls: ModelControlsState, props: ModelControlsProps) {
  const {
    variantOptions, modelKey, adjustedThinkingModels, pendingThinkingVariants, variantFor, cycleThinkingVariant, modelUnavailableText,
    currentMetadata, part, currentModelDisplayName, providerDisplayName, hasVariants, isAutoSelected, currentVariant,
    agentUnavailableText, currentAgent, controlIconSize, currentProviderId, modelSelectionReady, isUnavailable, controlTextSize, fit,
    readinessLabel, isCompact, providerLogoSize, isMobile, selection, setActiveMobilePanel, isReady, mobileTooltipOpen, buttonHeight,
    isModelSelectorOpen, modelMenuPlace, changeModelMenu, modelMenuRoom, providers, desktopModelQuery, selectFromPicker,
    modelPickerLabels, selectedModel, autoEntry, setModelSelectorOpen, modelPickerRenderVersion, providerOrder, modelListMaxHeight,
  } = controls;

  const thinkingSlot = (entry: ModelPickerEntry, state: { isHighlighted: boolean; isSelected: boolean }): JSX.Element => {
    if (variantOptions(entry.providerID, entry.modelID).length === 0 || (!state.isHighlighted && !state.isSelected)) return null;
    const key = modelKey(entry.providerID, entry.modelID);
    const adjusted = adjustedThinkingModels().has(key);
    const variant = pendingThinkingVariants().has(key) ? pendingThinkingVariants().get(key) : variantFor(entry.providerID, entry.modelID) ?? undefined;
    const label = variant ? formatEffortLabel(variant) : t("chat.modelControls.default");
    return (
      <View
        role="button"
        accessibilityLabel={`${t("chat.modelControls.thinking")}: ${label}`}
        tooltip={rowTooltip(t("chat.modelControls.thinking"))}
        onPress={() => cycleThinkingVariant(entry, 1, true)}
        class={cx(
          "-mx-1 flex-row rounded px-1 text-[12px] leading-[17px] whitespace-nowrap lowercase transition-colors hover:bg-interactive-hover",
          state.isHighlighted
            ? adjusted ? "text-interactive-selection-foreground" : "text-interactive-selection-foreground/70 hover:text-interactive-selection-foreground"
            : adjusted ? "text-foreground" : "text-muted-foreground hover:text-foreground",
        )}
      >
        {/* React keeps the space after the slash inside the separator ("/ "); the framework trims a
            trailing space in a Text, so the same 3 px comes from padding-end and the chips line up. */}
        <Text accessibilityElementsHidden class="pe-[0.1875rem] opacity-60">/</Text>
        <Text>{label}</Text>
      </View>
    );
  };

  const modelTooltip = () => {
    const unavailable = modelUnavailableText();
    if (unavailable) {
      return (
        <View class="min-w-[200px] max-w-[254px] text-[12.5px] leading-[18px] text-foreground">
          <TooltipLabelWithShortcut label={unavailable} shortcut={props.modelShortcut} />
        </View>
      );
    }
    const metadata = currentMetadata();
    if (!metadata) {
      return (
        <View class="min-w-[200px] max-w-[294px] text-[12.5px] leading-[18px] text-muted-foreground">
          <TooltipLabelWithShortcut label={t("chat.modelControls.metadataUnavailable")} shortcut={props.modelShortcut} />
        </View>
      );
    }
    const capabilities = capabilityIcons(metadata);
    const inputs = modalityIcons(metadata, "input");
    const outputs = modalityIcons(metadata, "output");
    return (
      <View testID={part("model-tooltip")} class="min-w-[240px] max-w-[294px] flex-col gap-3">
        <View class="flex-col gap-0.5">
          <View class="text-[12px] leading-[17px] font-semibold text-foreground">
            <TooltipLabelWithShortcut label={metadata.name || currentModelDisplayName()} shortcut={props.modelShortcut} />
          </View>
          <Text class="text-[12.5px] leading-[18px] text-muted-foreground">{providerDisplayName()}</Text>
          {hasVariants() && !isAutoSelected() ? (
            <View class="text-[12.5px] leading-[18px] text-muted-foreground">
              <TooltipLabelWithShortcut
                label={`${t("chat.modelControls.thinking")}: ${currentVariant() ? formatEffortLabel(currentVariant()) : t("chat.modelControls.default")}`}
                shortcut={props.thinkingShortcut}
              />
            </View>
          ) : null}
        </View>
        <View class="flex-col gap-1.5">
          <SectionTitle>{t("chat.modelControls.capabilities")}</SectionTitle>
          <View class="flex-row flex-wrap items-center gap-1.5">
            {capabilities.length > 0
              ? capabilities.map((icon) => <IconBadge icon={icon.icon} label={icon.label} />)
              : <Text class="text-[12.5px] leading-[18px] text-muted-foreground">{t("chat.modelControls.modeValue.none")}</Text>}
          </View>
        </View>
        <View class="flex-col gap-1.5">
          <SectionTitle>{t("chat.modelControls.modalities")}</SectionTitle>
          {(["input", "output"] as const).map((direction) => {
            const icons = direction === "input" ? inputs : outputs;
            return (
              <View class="flex-row items-center justify-between gap-3">
                <Text class="text-[12.5px] leading-[18px] font-medium text-muted-foreground">{t(direction === "input" ? "chat.modelControls.input" : "chat.modelControls.output")}</Text>
                <View class="flex-row items-center gap-1.5">
                  {icons.length > 0
                    ? icons.map((icon) => <IconBadge icon={icon.icon} label={`${icon.label} ${direction}`} />)
                    : <Text class="text-[12.5px] leading-[18px] text-muted-foreground">-</Text>}
                </View>
              </View>
            );
          })}
        </View>
        <View class="flex-col gap-1.5">
          <SectionTitle>{t("chat.modelControls.costPerMillion")}</SectionTitle>
          <MetaRow label="Input" value={formatCost(metadata.cost?.input)} />
          <MetaRow label="Output" value={formatCost(metadata.cost?.output)} />
          <MetaRow label="Cache read" value={formatCost(metadata.cost?.cache_read)} />
          <MetaRow label="Cache write" value={formatCost(metadata.cost?.cache_write)} />
        </View>
        <View class="flex-col gap-1.5">
          <SectionTitle>{t("chat.modelControls.limits")}</SectionTitle>
          <MetaRow label="Context" value={formatTokens(metadata.limit?.context)} />
          <MetaRow label="Output" value={formatTokens(metadata.limit?.output)} />
        </View>
        <View class="flex-col gap-1.5">
          <SectionTitle>{t("chat.modelControls.metadata")}</SectionTitle>
          <MetaRow label={t("chat.modelControls.knowledge")} value={formatKnowledge(metadata.knowledge)} />
          <MetaRow label={t("chat.modelControls.release")} value={formatDate(metadata.release_date)} />
        </View>
      </View>
    );
  };

  const agentTooltip = () => {
    const unavailable = agentUnavailableText();
    if (unavailable) {
      return (
        <View class="min-w-[200px] max-w-[254px] text-[12.5px] leading-[18px] text-foreground">
          <TooltipLabelWithShortcut label={unavailable} shortcut={props.agentShortcut} />
        </View>
      );
    }
    const agent = currentAgent();
    if (!agent) {
      return (
        <View class="min-w-[200px] max-w-[294px] text-[12.5px] leading-[18px] text-muted-foreground">
          <TooltipLabelWithShortcut label={t("chat.modelControls.noAgentSelected")} shortcut={props.agentShortcut} />
        </View>
      );
    }
    return <View class="max-w-[254px]"><AgentDetails agent={agent} shortcut={props.agentShortcut} /></View>;
  };

  const modelMark = (logoSize: string) => {
    if (isAutoSelected()) return <Icon name="openchamber" class={`${controlIconSize()} shrink-0`} />;
    if (props.modelUnavailable) return <Icon name="error-warning" class={`${controlIconSize()} shrink-0 text-status-warning`} />;
    if (currentProviderId()) return <ProviderLogo providerId={currentProviderId()} class={`${logoSize} shrink-0`} />;
    return <Icon name="pencil-ai" class={`${controlIconSize()} text-muted-foreground`} />;
  };

  const modelTriggerContent = () => (
    <>
      {!modelSelectionReady() ? (
        <>
          <ReadinessMark unavailable={isUnavailable()} class={`${controlIconSize()} shrink-0 text-muted-foreground`} />
          <Text class={cx(controlTextSize(), "min-w-0 whitespace-nowrap font-medium text-muted-foreground", !fit().modelLabel && "hidden")}>{readinessLabel()}</Text>
        </>
      ) : (
        <>
          {modelMark(isCompact() ? controlIconSize() : providerLogoSize())}
          <Text
            testID={part("model-label")}
            class={cx(
              controlTextSize(),
              "min-w-0 shrink truncate whitespace-nowrap font-medium",
              isCompact() ? (isMobile() ? "max-w-[120px]" : "max-w-[220px]") : "max-w-[260px] text-foreground", !fit().modelLabel && "hidden",
            )}
          >
            {currentModelDisplayName()}
          </Text>
        </>
      )}
    </>
  );

  const modelSelector = () => {
    if (isCompact() && selection()) {
      return <MobileModelButton model={selection()?.model} onOpenModel={() => setActiveMobilePanel("model")} className="min-w-0" />;
    }
    if (isCompact()) {
      return (
        <View
          testID={part("model-trigger")}
          role="button"
          accessibilityLabel={modelUnavailableText() ?? currentModelDisplayName()}
          disabled={!isReady()}
          onPress={isReady() ? () => setActiveMobilePanel("model") : undefined}
          delayLongPress={LONG_PRESS_MS}
          onLongPress={isReady() ? () => mobileTooltipOpen.set("model") : undefined}
          class={cx("min-w-0 flex-row items-center gap-1.5", isReady() ? "hover:opacity-70" : "opacity-60", buttonHeight())}
        >
          {modelTriggerContent()}
        </View>
      );
    }
    return (
      <HoverableTooltip testID={part("model-card")} delay={600} content={modelTooltip} triggerClass="min-w-0 shrink">
        <DropdownMenu
          testID={part("model-menu")}
          open={isReady() && isModelSelectorOpen() && modelMenuPlace.ready()}
          onOpenChange={changeModelMenu}
          side={modelMenuPlace.side()}
          align="end"
          alignOffset={-40}
          constrainToMain
          collisionSide="none"
          onPosition={({ available }) => modelMenuRoom.set(available.height)}
          contentClass={`w-[424px] max-w-[${windowSize().width - 32}px] flex-col p-0`}
          trigger={
            <View
              ref={modelMenuPlace.ref}
              testID={part("model-trigger")}
              role="button"
              accessibilityLabel={modelUnavailableText() ?? currentModelDisplayName()}
              accessibilityState={{ expanded: isModelSelectorOpen() }}
              class={cx("min-w-0 flex-row items-center gap-1.5 overflow-hidden hover:opacity-70", buttonHeight())}
            >
              {modelTriggerContent()}
            </View>
          }
        >
          <ModelPickerList
            testID={part("model-picker")}
            clipCorners
            overlayScrollbar
            providers={providers()}
            favoriteModels={props.favoriteModels ?? NO_ENTRIES}
            recentModels={props.recentModels ?? NO_ENTRIES}
            space={props.space ?? null}
            searchQuery={desktopModelQuery()}
            onSearchQueryChange={(query: string) => desktopModelQuery.set(query)}
            onSelect={selectFromPicker}
            labels={modelPickerLabels()}
            selectedModel={selectedModel()}
            leadingEntry={autoEntry()}
            sectionRail
            stickyHeaders={false}
            searchAction={selection() ? null : props.connectProvider ?? null}
            leadingAction={props.onRunInParallel ? {
              label: t("chat.modelControls.runInParallel"),
              icon: <ArrowsMerge class="size-3.5 shrink-0" />,
              onSelect: () => {
                setModelSelectorOpen(false);
                props.onRunInParallel?.();
              },
            } : null}
            hiddenModels={props.hiddenModels ?? NO_HIDDEN}
            onVariantKey={(event: ModelPickerKeyEvent, entry: ModelPickerEntry) => {
              if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return false;
              const forwardKey = direction() === "rtl" ? "ArrowLeft" : "ArrowRight";
              if (!cycleThinkingVariant(entry, event.key === forwardKey ? 1 : -1)) return false;
              event.preventDefault();
              event.stopPropagation();
              return true;
            }}
            isFavorite={(entry: ModelPickerEntry) => snapshot(useUIStore).isFavoriteModel(entry.providerID, entry.modelID)}
            onToggleFavorite={(entry: ModelPickerEntry) => snapshot(useUIStore).toggleFavoriteModel(entry.providerID, entry.modelID)}
            renderRowEnd={thinkingSlot}
            renderVersion={modelPickerRenderVersion()}
            onReorderFavorite={(active: ModelPickerEntry, over: ModelPickerEntry) =>
              snapshot(useUIStore).reorderFavoriteModel(active.providerID, active.modelID, over.providerID, over.modelID)}
            providerOrder={providerOrder()}
            onReorderProvider={(order: string[]) => snapshot(useUIStore).setProviderOrder(order)}
            reorderProviderTitle={t("chat.modelControls.reorderProviderTitle")}
            footerContent={(active: ModelPickerEntry | undefined) => (
              <View class="flex-row items-center gap-x-4 overflow-hidden whitespace-nowrap">
                <Text>{t("chat.modelControls.keyboardHintNavigate")}</Text>
                {props.agentShortcut ? <Text>{t("chat.modelControls.keyboardHintSwitchAgent", { shortcut: props.agentShortcut })}</Text> : null}
                {active && variantOptions(active.providerID, active.modelID).length > 0 ? <Text>{t("chat.modelControls.keyboardHintThinking")}</Text> : null}
              </View>
            )}
            maxHeightClassName="max-h-[400px] flex-1"
            maxHeightStyle={{ maxHeight: modelListMaxHeight() }}
            tooltipsEnabled={isModelSelectorOpen()}
            onEscape={() => setModelSelectorOpen(false)}
          />
        </DropdownMenu>
      </HoverableTooltip>
    );
  };

  return { agentTooltip, modelSelector };
}

export type ModelSelectorParts = ReturnType<typeof createModelSelector>;
