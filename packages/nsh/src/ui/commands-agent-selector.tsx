import { colorScheme, computed, effect, Image, platform, signal, Text, untracked, View, windowSize } from "nsh";
import { useContext } from "react";

import { ThemeSystemContext } from "@/contexts/theme-system-context";
import { createAgentColorResolver } from "@/lib/agentColors";
import { agentLabel } from "@/lib/agentLabel";
import type { Agent } from "@/lib/opencode/model";
import { getDefaultTheme } from "@/lib/theme/themes";
import { filterVisibleAgents } from "@/stores/useAgentsStore";
import { selectCatalogLoadedForDirectory, selectConfigAgentsForDirectory, useConfigStore } from "@/stores/useConfigStore";
import { useUIStore } from "@/stores/useUIStore";

import { afterPageShows } from "../host/open-reads";
import { t, translate } from "../lib/i18n";
import { restingColor as restingAgentColor } from "../state/agent-color";
import { useHook } from "../state/hooks/use-hook";
import { cx } from "./class-names";
import { DropdownMenu, DropdownMenuItem } from "./dropdown-menu/dropdown-menu";
import { DropdownTriggerEdges, dropdownTriggerVariants, INLINE_DROPDOWN_TRIGGER_CLASS } from "./dropdown-trigger/dropdown-trigger";
import { icons } from "./icons";
import { MobileOverlayPanel } from "./mobile-overlay-panel/mobile-overlay-panel";
import { MobileSheetRow } from "./mobile-sheet-list/mobile-sheet-list";
import { Spinner } from "./spinner";

export type AgentSelectorProps = {
  agentName: string;
  onChange: (agentName: string) => void;
  className?: string;
  filter?: (agent: Agent) => boolean;
  dropdownPortalToBody?: boolean;
  directory?: string | null;
  agentsStoreAgents?: readonly Agent[];
  visibleAgents?: readonly Agent[];
  loadAgentsStore?: () => void | Promise<void>;
  deviceIsMobile?: boolean;
  worktreeSetupFailed?: boolean;
  getAgentColor?: (name: string) => { color: string; restingColor: string } | undefined;
  defaultOpen?: boolean;
  testID?: string;
};

const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const ICON = "size-4 shrink-0 tint-current";
const EMPTY_AGENTS: readonly Agent[] = [];

function showsInRoster(agent: Agent & { options?: { hidden?: boolean } }) {
  return agent.hidden !== true && agent.options?.hidden !== true;
}

export function AgentSelector(props: AgentSelectorProps) {
  const configAgents = computed(() => useConfigStore((state) => selectConfigAgentsForDirectory(state, props.directory)));
  const rawAgents = computed(() =>
    props.directory !== undefined || configAgents().length > 0 ? configAgents() : props.agentsStoreAgents ?? EMPTY_AGENTS);
  const agentCount = computed(() => rawAgents().length);
  const agents = computed(() => {
    const activeAgents = useConfigStore((state) => state.agents);
    const visible = props.visibleAgents ?? (rawAgents() === activeAgents
      ? useConfigStore.getState().getVisibleAgents()
      : rawAgents().filter(showsInRoster));
    return props.filter ? visible.filter(props.filter) : visible;
  });
  const isReady = computed(() => useConfigStore((state) =>
    selectCatalogLoadedForDirectory(state, "agents", props.directory)
    || (props.directory === undefined && state.agents.length > 0)));
  const isUnavailable = () => props.worktreeSetupFailed === true
    || useConfigStore((state) => state.lastDisconnectReason === "init_error");
  const mobile = computed(() => useUIStore((state) => state.isMobile) || (props.deviceIsMobile ?? !platform.desktop));
  const mobileOpen = signal(props.defaultOpen ?? false);
  const desktopOpen = signal(props.defaultOpen ?? false);
  const selectedLabel = () => {
    const agent = rawAgents().find(({ name }) => name === props.agentName);
    return agent ? agentLabel(agent, translate) : props.agentName;
  };
  const emptyLabel = () => t("settings.commands.agentSelector.notSelected");
  const status = () => isUnavailable() ? t("common.unavailable") : t("common.loading");
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const rowID = (name: string) => id(name === "" ? "none" : `agent-${name}`);
  const choose = (name: string) => props.onChange(name);
  const chooseMobile = (name: string) => {
    choose(name);
    mobileOpen.set(false);
  };
  const themeSystem = useHook(() => useContext(ThemeSystemContext));
  const theme = computed(() => themeSystem()?.currentTheme ?? getDefaultTheme(colorScheme() === "dark"));
  const resolveColor = computed(() => createAgentColorResolver(
    theme(),
    filterVisibleAgents(useConfigStore((state) => state.agents)),
  ));
  const agentColor = (name: string) => {
    const given = props.getAgentColor?.(name);
    if (given) return given;
    const { color } = resolveColor()(name);
    return { color, restingColor: restingAgentColor(color, theme()) };
  };
  const optionColor = (name: string) => agentColor(name).color;
  const restingColor = () => props.agentName ? agentColor(props.agentName).restingColor : undefined;
  const restingTone = () => props.agentName ? "" : "text-muted-foreground";

  effect(() => {
    const directory = props.directory;
    const count = agentCount();
    const loadAgentsStore = props.loadAgentsStore;
    return untracked(() => {
      const { loadAgents } = useConfigStore.getState();
      if (directory !== undefined) {
        const load = () => void loadAgents({ directory });
        if (selectCatalogLoadedForDirectory(useConfigStore.getState(), "agents", directory)) return afterPageShows(load);
        load();
      } else if (count === 0) {
        void loadAgents();
        void loadAgentsStore?.();
      }
    });
  });
  effect(() => {
    if (mobile() || !isReady()) desktopOpen.set(false);
  });

  const mobileLabel = () => !isReady() && !props.agentName
    ? status()
    : selectedLabel() || t("settings.commands.agentSelector.selectAgentPlaceholder");
  const mobileTrigger = () => (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={mobileLabel()}
      accessibilityState={{ disabled: !isReady() }}
      disabled={!isReady()}
      onPress={isReady() ? () => mobileOpen.set(true) : undefined}
      class={cx(dropdownTriggerVariants({ size: "mobile" }), "self-start max-w-full", props.className)}
    >
      <DropdownTriggerEdges />
      <View class="flex-row items-center gap-2">
        {!isReady() && !props.agentName && !isUnavailable() ? (
          <Spinner class="h-3.5 w-3.5 text-muted-foreground" />
        ) : (
          <Image
            src={icons[!isReady() && !props.agentName ? "error-warning" : "robot-2"]}
            accessibilityElementsHidden
            class={`${ICON} text-muted-foreground`}
          />
        )}
        <Text class={cx(META, "whitespace-nowrap", !isReady() && !props.agentName
          ? "text-muted-foreground"
          : "font-medium text-surface-elevated-foreground")}
        >
          {mobileLabel()}
        </Text>
      </View>
      <Image src={icons["arrow-down-s"]} accessibilityElementsHidden class={`${ICON} text-muted-foreground`} />
    </View>
  );

  return () => mobile() ? (
    <>
      {mobileTrigger()}
      <MobileOverlayPanel
        open={mobileOpen()}
        onClose={() => mobileOpen.set(false)}
        title={t("settings.commands.agentSelector.title")}
        closeLabel={t("dialog.common.actions.close")}
      >
        <MobileSheetRow
          rowTestID={id("none-row")}
          testID={rowID("")}
          label={emptyLabel()}
          selected={!props.agentName}
          onPress={() => chooseMobile("")}
        />
        <Each of={agents()} key={(agent) => agent.name}>
          {(agent) => (
            <MobileSheetRow
              rowTestID={id(`agent-${agent().name}-row`)}
              testID={rowID(agent().name)}
              label={agentLabel(agent(), translate)}
              selected={agent().name === props.agentName}
              onPress={() => chooseMobile(agent().name)}
            />
          )}
        </Each>
      </MobileOverlayPanel>
    </>
  ) : !isReady() ? (
    <View
      testID={props.testID}
      class={cx(props.className, "h-8 max-[1025px]:pointer-coarse:min-h-9 max-w-full min-w-0 self-start flex-row items-center gap-1.5 rounded-[7px] bg-transparent px-1.5 -ms-1.5 opacity-60")}
    >
      {props.agentName || isUnavailable() ? (
        <Image
          src={icons[props.agentName ? "ai-agent" : "error-warning"]}
          class={cx(ICON, restingTone())}
          accessibilityElementsHidden
          style={{ tintColor: restingColor() }}
        />
      ) : <Spinner class="text-muted-foreground" />}
      <Text class={`${META} shrink-0 font-medium whitespace-nowrap text-muted-foreground`}>{selectedLabel() || status()}</Text>
      <Image src={icons["arrow-down-s"]} accessibilityElementsHidden class={`${ICON} text-muted-foreground`} />
    </View>
  ) : (
    <DropdownMenu
      portalToBody={props.dropdownPortalToBody}
      open={desktopOpen()}
      onOpenChange={(next) => desktopOpen.set(next)}
      align="center"
      contentClass="max-w-[300px]"
      trigger={
        <View
          testID={props.testID}
          role="button"
          accessibilityLabel={selectedLabel() || emptyLabel()}
          accessibilityState={{ expanded: desktopOpen() }}
          class={cx(props.className, INLINE_DROPDOWN_TRIGGER_CLASS, "self-start -ms-1.5 hover:bg-interactive-hover/50")}
        >
          <Image src={icons["ai-agent"]} accessibilityElementsHidden class={cx(ICON, restingTone())} style={{ tintColor: restingColor() }} />
          <Text
            class={cx(META, "shrink-0 truncate text-start font-medium", props.agentName ? "text-foreground" : "text-muted-foreground")}
            style={{ maxWidth: Math.min(windowSize().width * 0.48, 256) }}
          >
            {selectedLabel() || emptyLabel()}
          </Text>
          <Image src={icons["arrow-down-s"]} accessibilityElementsHidden class={`${ICON} text-muted-foreground`} />
        </View>
      }
    >
      <DropdownMenuItem testID={rowID("")} accessibilityLabel={emptyLabel()} class={META} onSelect={() => choose("")}>
        <Text class={`${META} text-muted-foreground`}>{emptyLabel()}</Text>
      </DropdownMenuItem>
      <Each of={agents()} key={(agent) => agent.name}>
        {(agent) => {
          const color = () => optionColor(agent().name);
          const token = () => /^var\(--([\w-]+)\)$/.exec(color() ?? "")?.[1];
          return (
            <DropdownMenuItem
              testID={rowID(agent().name)}
              accessibilityLabel={agentLabel(agent(), translate)}
              class={META}
              onSelect={() => choose(agent().name)}
            >
              <View
                testID={props.testID ? `${props.testID}-dot-${agent().name}` : undefined}
                accessibilityElementsHidden
                class={cx("size-1 shrink-0 rounded-full", token() && `bg-${token()}`)}
                style={color() && !token() ? { backgroundColor: color() } : undefined}
              />
              <Text class={`${META} flex-1 truncate font-medium`}>{agentLabel(agent(), translate)}</Text>
              {agent().name === props.agentName
                ? <Image src={icons.check} accessibilityElementsHidden class={ICON} />
                : null}
            </DropdownMenuItem>
          );
        }}
      </Each>
    </DropdownMenu>
  );
}
