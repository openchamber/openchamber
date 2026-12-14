import { host, View } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { HeaderContextUsage } from "../../src/ui/header-context-usage";
import type { UsageTone } from "../../src/ui/header-context-usage";
import {
  HEADER_BUTTON_CLASS_NSH,
  HEADER_CONTEXT_COST,
  HEADER_CONTEXT_DIRECTORY,
  HEADER_CONTEXT_LIMIT,
  HEADER_CONTEXT_SESSION,
  HEADER_CONTEXT_TOKENS,
  headerContextUsageStates,
} from "../../src/ui/header-context-usage.states";

const usageTone = (percent: number | null): UsageTone => (percent === null ? "safe" : percent >= 80 ? "critical" : percent >= 50 ? "warn" : "safe");

export function HeaderContextUsageFixture() {
  useUIStore.setState({
    workStatusPanelVisible: host.params.card === "visible" || host.params.card === "hidden-session",
    workStatusHiddenSections: host.params.card === "hidden-session" ? ["session"] : [],
  });
  const fill = host.params.fill === "compacted" ? { state: "compacted" as const } : host.params.fill === "none" ? null : { state: "measured" as const, totalTokens: HEADER_CONTEXT_TOKENS };
  const sessionId = host.params.session === "none" ? null : HEADER_CONTEXT_SESSION;
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {headerContextUsageStates.map(({ id, width, direction }) => (
        <View testID={`${id}-frame`} class="flex-row" style={{ width, direction }}>
          <HeaderContextUsage
            testID={id}
            buttonClass={HEADER_BUTTON_CLASS_NSH}
            directory={HEADER_CONTEXT_DIRECTORY}
            reading={{ sessionId, fill, limit: HEADER_CONTEXT_LIMIT }}
            totalCost={host.params.cost === "none" ? null : host.params.cost === "0" ? 0 : HEADER_CONTEXT_COST}
            usageTone={usageTone}
          />
        </View>
      ))}
    </View>
  );
}
