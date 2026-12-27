import { Image, Text, View, type ViewRef, windowSize } from "nsh";

import { formatEffortLabel, getEffortTone } from "@/components/chat/mobileControlsUtils";
import { agentLabel } from "@/lib/agentLabel";
import type { Agent } from "@/lib/opencode/model";
import { rankByQuery } from "@/lib/search/fuzzySearch";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { snapshot } from "../state/bind";
import { TooltipLabelWithShortcut } from "./action-toolbar/action-toolbar";
import { AgentDescriptionTooltip } from "./agent-description-tooltip";
import { cx } from "./class-names";
import { DropdownMenu, DropdownMenuItem, DropdownMenuSearchInput } from "./dropdown-menu/dropdown-menu";
import { HoverableTooltip } from "./hoverable-tooltip";
import { Icon } from "./icon";
import { icons } from "./icons";
import { PICKER_SECTION_HEADER_CLASS } from "./mobile-sheet-list/mobile-sheet-list";
import { EFFORT_TONE_CLASS, LONG_PRESS_MS, type ModelControlsProps } from "./model-controls-model";
import type { ModelSelectorParts } from "./model-controls-model-selector";
import { AgentFavoriteToggle, ReadinessMark } from "./model-controls-parts";
import type { ModelControlsState } from "./model-controls-state";
import { ThinkingLevelMenu } from "./thinking-level-menu";

export function createAgentSelector(controls: ModelControlsState, modelParts: ModelSelectorParts, props: ModelControlsProps) {
  const {
    currentVariant, selection, controlIconSize, fit, controlTextSize, part, isMobile, isReady, hasVariants, isAutoSelected, isCompact,
    displayVariants, selectVariant, buttonHeight, setActiveMobilePanel, uiAgentName, selectAgent, isFavoriteAgent,
    agentUnavailableText, agentDisplayName, canSelectAgent, mobileTooltipOpen, agentSelectionReady, isUnavailable, readinessLabel,
    agentSearchQuery, selectableAgents, agentSelectorOpen, agentMenuPlace, changeAgentMenu, agentSearchCapture,
  } = controls;
  const { agentTooltip } = modelParts;

  const variantTooltipText = () => {
    const label = currentVariant() ? formatEffortLabel(currentVariant()) : t("chat.modelControls.default");
    const origin = selection() ? "chosen" : props.variantOrigin ?? "chosen";
    if (origin === "remembered") return t("chat.modelControls.rememberedVariantTooltip", { variant: label });
    if (origin === "inherited") return t("chat.modelControls.inheritedVariantTooltip", { variant: label });
    return `${t("chat.modelControls.thinking")}: ${label}`;
  };

  const variantTriggerContent = () => {
    const grey = getEffortTone(currentVariant()) === "default";
    return (
      <>
        <Icon name="brain-ai-3" class={cx(controlIconSize(), "shrink-0 text-muted-foreground group-hover:text-foreground", !fit().variantIcon && "hidden")} />
        <Text accessibilityElementsHidden class={cx(controlTextSize(), "text-muted-foreground/60", !fit().variantLabel && "hidden")}>/</Text>
        <Text
          testID={part("variant-label")}
          class={cx(
            controlTextSize(),
            "min-w-0 truncate font-medium lowercase",
            EFFORT_TONE_CLASS[getEffortTone(currentVariant())],
            grey ? "group-hover:text-foreground" : "group-hover:opacity-100",
            isMobile() ? "max-w-[60px]" : "max-w-[120px]", !fit().variantLabel && "hidden",
          )}
        >
          {currentVariant() ? formatEffortLabel(currentVariant()) : t("chat.modelControls.default")}
        </Text>
      </>
    );
  };

  const variantSelector = () => {
    if (!isReady() || !hasVariants() || isAutoSelected() || (!isCompact() && !fit().variantTrigger)) return null;
    if (!isCompact()) {
      return (
        <ThinkingLevelMenu
          variants={displayVariants()}
          value={currentVariant()}
          onSelect={selectVariant}
          triggerIsButton={false}
          contentProps={{ side: "top", align: "end", alignOffset: -40 }}
          tooltip={<TooltipLabelWithShortcut label={variantTooltipText()} shortcut={props.thinkingShortcut} />}
          trigger={
            <View
              testID={part("variant-trigger")}
              role="button"
              accessibilityLabel={variantTooltipText()}
              class={cx("group shrink-0 flex-row items-center gap-1 overflow-hidden", buttonHeight())}
            >
              {variantTriggerContent()}
            </View>
          }
          keyHints={{ shortcut: props.thinkingShortcut }}
        />
      );
    }
    return (
      <View
        testID={part("variant-trigger")}
        role="button"
        accessibilityLabel={variantTooltipText()}
        focusable={false}
        onPress={() => setActiveMobilePanel("variant")}
        class={`group -my-[5px] shrink-0 flex-row items-center gap-1 px-1.5 ${buttonHeight()}`}
      >
        {variantTriggerContent()}
      </View>
    );
  };

  const agentMark = () => {
    if (props.agentUnavailable) return <Icon name="error-warning" class={`${controlIconSize()} shrink-0 text-status-warning`} />;
    const name = uiAgentName();
    const color = name ? props.restingAgentColor?.(name) : undefined;
    return (
      <Image
        src={icons["ai-agent"]}
        accessibilityElementsHidden
        class={cx(controlIconSize(), "shrink-0 tint-current", !name && "text-muted-foreground")}
        style={color ? { tintColor: color } : undefined}
      />
    );
  };

  let firstAgentItem: ViewRef | null = null;
  const rememberFirstAgent = (node: ViewRef) => {
    firstAgentItem = node;
  };
  const focusFirstAgent = () => {
    firstAgentItem?.focus();
  };
  const agentMenuItem = (agent: Agent, first = false) => (
    <AgentDescriptionTooltip description={agent.description}>
      <DropdownMenuItem testID={part(`agent-${agent.name}`)} accessibilityLabel={agentLabel(agent, t)} class="text-[12.5px] leading-[18px]" itemRef={first ? rememberFirstAgent : undefined} onSelect={() => selectAgent(agent.name)}>
        <View class="w-full flex-row items-center gap-1.5">
          {(() => {
            const color = props.agentColor?.(agent.name);
            const token = color ? /^var\(--([\w-]+)\)$/.exec(color)?.[1] : undefined;
            return <View class={cx("size-1 rounded-full", token && `bg-${token}`)} style={color && !token ? { backgroundColor: color } : undefined} />;
          })()}
          <Text class="min-w-0 truncate font-medium">{agentLabel(agent, t)}</Text>
          <View class="ms-auto shrink-0 flex-row items-center gap-1.5">
            {agent.name === uiAgentName() ? <Icon name="check" class="size-4" /> : null}
            <AgentFavoriteToggle
              testID={part(`agent-${agent.name}-favorite`)}
              inMenu
              favorite={isFavoriteAgent(agent)}
              onToggle={() => snapshot(useUIStore).toggleFavoriteAgent(agent.name)}
            />
          </View>
        </View>
      </DropdownMenuItem>
    </AgentDescriptionTooltip>
  );

  const agentSelector = () => {
    if (isCompact()) {
      const name = uiAgentName();
      const color = !props.agentUnavailable && name ? props.restingAgentColor?.(name) : undefined;
      return (
        <View
          testID={part("agent-trigger")}
          role="button"
          accessibilityLabel={agentUnavailableText() ?? agentDisplayName()}
          disabled={!canSelectAgent()}
          onPress={canSelectAgent() ? () => setActiveMobilePanel("agent") : undefined}
          delayLongPress={LONG_PRESS_MS}
          onLongPress={canSelectAgent() ? () => mobileTooltipOpen.set("agent") : undefined}
          class={cx("-my-[5px] min-w-0 max-[1025px]:pointer-coarse:min-w-9 shrink-0 flex-row items-center gap-1.5 transition-colors", buttonHeight(), canSelectAgent() ? "hover:opacity-70" : "opacity-60")}
        >
          {!agentSelectionReady() ? (
            <>
              <ReadinessMark unavailable={isUnavailable()} class={`${controlIconSize()} shrink-0 text-muted-foreground`} />
              <Text class={`${controlTextSize()} min-w-0 truncate font-medium text-muted-foreground`}>{readinessLabel()}</Text>
            </>
          ) : (
            <>
              {props.agentUnavailable ? agentMark() : null}
              <Text
                testID={part("agent-label")}
                class={cx(controlTextSize(), "min-w-0 truncate font-medium", (props.agentUnavailable || !name) && "text-foreground")}
                style={color ? { color } : undefined}
              >
                {agentDisplayName()}
              </Text>
            </>
          )}
        </View>
      );
    }
    const query = () => agentSearchQuery().trim();
    const sorted = () => {
      const list = [...selectableAgents()].sort((a, b) => a.name.localeCompare(b.name));
      return rankByQuery(list, agentSearchQuery(), (agent) => [agent.name, agentLabel(agent, t), agent.displayName, agent.description]);
    };
    const favoriteRows = () => (query() ? [] : selectableAgents().filter(isFavoriteAgent));
    const otherRows = () => (favoriteRows().length > 0 ? sorted().filter((agent) => !isFavoriteAgent(agent)) : sorted());
    return (
      <View class="shrink-0 flex-row items-center gap-2">
        <HoverableTooltip testID={part("agent-card")} delay={600} content={agentTooltip}>
          <DropdownMenu
            testID={part("agent-menu")}
            open={canSelectAgent() && agentSelectorOpen() && agentMenuPlace.ready()}
            onOpenChange={changeAgentMenu}
            side={agentMenuPlace.side()}
            align="end"
            alignOffset={-40}
            constrainToMain
            collisionSide="none"
            contentClass={`w-[280px] max-w-[${windowSize().width - 32}px] flex-col overflow-hidden p-0`}
            trigger={
              <View
                ref={agentMenuPlace.ref}
                testID={part("agent-trigger")}
                role="button"
                accessibilityLabel={agentUnavailableText() ?? agentDisplayName()}
                accessibilityState={{ expanded: agentSelectorOpen() }}
                class={cx("min-w-0 flex-row items-center gap-1.5 overflow-hidden hover:opacity-70", buttonHeight())}
              >
                {!agentSelectionReady() ? (
                  <>
                    <ReadinessMark unavailable={isUnavailable()} class={`${controlIconSize()} shrink-0 text-muted-foreground`} />
                    <Text class={cx(controlTextSize(), "min-w-0 truncate font-medium text-muted-foreground", !fit().agentLabel && "hidden")}>{readinessLabel()}</Text>
                  </>
                ) : (
                  <>
                    {agentMark()}
                    <Text
                      testID={part("agent-label")}
                      class={cx(controlTextSize(), "min-w-0 truncate font-medium text-foreground", props.isDesktopShell && "max-w-[220px]", !fit().agentLabel && "hidden")}
                    >
                      {agentDisplayName()}
                    </Text>
                  </>
                )}
              </View>
            }
          >
            <View class="border-b border-oc-edge-muted px-2 py-1">
              <View class="relative flex-row items-center">
                <Icon name="search" class="absolute start-2.5 size-3.5 text-muted-foreground" />
                <DropdownMenuSearchInput
                  testID={part("agent-search")}
                  bare
                  size="compact"
                  autoFocus
                  value={agentSearchQuery()}
                  onChange={(next) => agentSearchQuery.set(next)}
                  captureKeys={["down", "ctrl+n"]}
                  onFocus={agentSearchCapture.onFocus}
                  onBlur={agentSearchCapture.onBlur}
                  onKeyDown={({ key, modifiers }) => {
                    if (key === "ArrowDown" || (key === "n" && modifiers.control && !modifiers.alt && !modifiers.platform && !modifiers.shift)) focusFirstAgent();
                  }}
                  onSubmit={() => {
                    const top = favoriteRows()[0] ?? otherRows()[0];
                    if (top) selectAgent(top.name);
                  }}
                  placeholder={t("chat.modelControls.searchAgents")}
                  label={t("chat.modelControls.searchAgents")}
                  class={props.isMobile ? "rounded-none ps-8 pe-0" : "rounded-none px-0"}
                  inputClass={props.isMobile ? "text-[12.5px]" : "h-7 ps-8 pe-0 text-[12.5px]"}
                />
              </View>
            </View>
            <View class="max-h-[400px] flex-1 py-1 ps-1 pe-2.5">
              {sorted().length === 0 ? (
                <Text class="px-2 py-4 text-center text-[12.5px] leading-[18px] text-muted-foreground">{t("chat.modelControls.noAgentsFound")}</Text>
              ) : favoriteRows().length > 0 ? (
                <>
                  <View role="group" accessibilityLabel={t("chat.modelControls.favorites")}>
                    <View class={PICKER_SECTION_HEADER_CLASS}>
                      <Text class="min-w-0 truncate">{t("chat.modelControls.favorites")}</Text>
                      {props.agentShortcut ? (
                        <Text class="ms-auto shrink-0 font-normal normal-case tracking-normal">
                          {t("chat.modelControls.favoriteAgentsCycleHint", { shortcut: props.agentShortcut })}
                        </Text>
                      ) : null}
                    </View>
                    {favoriteRows().map((agent, index) => agentMenuItem(agent, index === 0))}
                  </View>
                  {otherRows().length > 0 ? (
                    <>
                      <View class="my-1 h-px bg-oc-edge-muted" />
                      <View role="group" accessibilityLabel={t("chat.modelControls.agentsSection")}>
                        <View class={PICKER_SECTION_HEADER_CLASS}>
                          <Text>{t("chat.modelControls.agentsSection")}</Text>
                        </View>
                        {otherRows().map((agent) => agentMenuItem(agent))}
                      </View>
                    </>
                  ) : null}
                </>
              ) : (
                sorted().map((agent, index) => agentMenuItem(agent, index === 0))
              )}
            </View>
          </DropdownMenu>
        </HoverableTooltip>
      </View>
    );
  };

  return { agentSelector, variantSelector };
}

export type AgentSelectorParts = ReturnType<typeof createAgentSelector>;
