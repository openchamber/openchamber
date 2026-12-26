import { computed, Image, Text, View } from "nsh";

import { isAgentMissingForDirectory } from "@/components/chat/agentAvailability";
import { getAgentDisplayName } from "@/components/chat/mobileControlsUtils";
import { isAutoModel } from "@/lib/routing/autoModel";
import { useConfigStore } from "@/stores/useConfigStore";
import { useSelectionStore } from "@/sync/selection-store";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { t } from "../lib/i18n";
import { icons } from "./icons";

export type MobileAgentButtonProps = {
  onCycleAgent: () => void;
  onOpenAgentPanel: () => void;
  className?: string;
  currentSessionId?: string | null;
  directory?: string | null;
  restingAgentColor?: string | ((name: string) => string);
  testID?: string;
};

const LONG_PRESS_MS = 500;

export function MobileAgentButton(props: MobileAgentButtonProps) {
  const hidden = computed(() => useConfigStore((state) => isAutoModel(state.currentProviderId, state.currentModelId)));
  const agentName = computed(() => {
    const sessionId = props.currentSessionId === undefined
      ? useSessionUIStore((state) => state.currentSessionId)
      : props.currentSessionId;
    const sessionAgentName = useSelectionStore((state) => (sessionId ? state.getSessionAgentSelection(sessionId) : null));
    const currentAgentName = useConfigStore((state) => state.currentAgentName);
    return sessionAgentName || currentAgentName;
  });
  const agentUnavailable = computed(() => {
    const directory = props.currentSessionId === undefined
      ? useSessionUIStore((state) => state.currentSessionDirectory)
      : props.directory;
    const name = agentName();
    return useConfigStore((state) => isAgentMissingForDirectory(state, directory || undefined, name));
  });
  const label = computed(() => {
    const name = agentName();
    const agents = useConfigStore((state) => state.getVisibleAgents());
    return name || agents.length ? getAgentDisplayName(agents, name) : t("chat.modelControls.selectAgent");
  });
  const unavailableText = computed(() => {
    const name = agentName();
    return agentUnavailable() && name ? t("chat.modelControls.agentUnavailable", { agent: name }) : undefined;
  });
  const restingColor = () => {
    const color = props.restingAgentColor;
    const name = agentName();
    return typeof color === "function" ? (name ? color(name) : undefined) : color;
  };
  const title = () => unavailableText() ?? label();

  return () => hidden() ? null : (
    <View
      testID={props.testID}
      role="button"
      accessible
      accessibilityLabel={title()}
      captureKeys={["enter", "space"]}
      onContextMenu={() => {}}
      onPress={() => props.onCycleAgent()}
      onLongPress={() => props.onOpenAgentPanel()}
      delayLongPress={LONG_PRESS_MS}
      class={`h-9 -my-[5px] min-h-0 min-w-0 max-[1025px]:pointer-coarse:min-w-9 shrink flex-row items-center rounded-[9px] text-[16px] leading-[23px] font-medium antialiased hover:bg-interactive-hover ${unavailableText() ? "gap-1" : ""} ${props.className ?? ""}`}
      tooltip={<Text class="rounded-sm bg-surface-elevated px-1 text-[12px] text-surface-elevated-foreground">{title()}</Text>}
    >
      {unavailableText() ? (
        <Image
          testID={props.testID ? `${props.testID}-warning` : undefined}
          src={icons["error-warning"]}
          accessibilityElementsHidden
          class="size-3.5 shrink-0 tint-current text-status-warning"
        />
      ) : null}
      <Text
        class={`min-w-0 shrink truncate ${unavailableText() ? "text-foreground" : "text-mobile-agent-button-resting"}`}
        style={unavailableText() ? undefined : { color: restingColor() }}
      >
        {label()}
      </Text>
    </View>
  );
}
