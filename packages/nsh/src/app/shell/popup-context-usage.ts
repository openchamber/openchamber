import type { Accessor } from "nsh";

import { DEFAULT_CONTEXT_LIMIT } from "@/components/chat/work-status/contextUsage";
import { useSubagentCostRollup } from "@/components/chat/work-status/useSubagentCostRollup";
import { findAnsweringModelKey, findSessionModelKey, resolveContextLimits } from "@/lib/routing/contextWindowLimits";
import { useConfigStore } from "@/stores/useConfigStore";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { findLatestContextFill } from "@/stores/utils/tokenUtils";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { memo, select } from "../../state/bind";
import { readableServer } from "../../state/connection-bridge";
import { useHook } from "../../state/hooks/use-hook";
import type { RailContextUsage } from "../../ui/context-panel-rail";
import { shownCost } from "../chat/work-status-sections";
import { observeSessionContext } from "../context-panel/session-context";

export function readPopupContextUsage(): Accessor<RailContextUsage | undefined> {
  const sessionId = select(useSessionUIStore, (state) => state.currentSessionId);
  const directory = select(useSessionUIStore, (state) => state.currentSessionDirectory);
  const page = observeSessionContext({ sessionId, directory, visible: () => true, server: readableServer });
  const providers = select(useConfigStore, (state) => state.providers);
  const fallbackLimit = select(useConfigStore, (state) => state.getCurrentModel()?.limit);
  const cost = useHook(() => {
    const id = sessionId();
    const held = useGlobalSessionsStore((state) => Boolean(id && state.entityById.has(id)));
    return shownCost(useSubagentCostRollup(id), held, page()?.session?.cost ?? null).totalCost;
  });
  return memo(() => {
    const id = sessionId();
    const shown = page();
    const messages = (shown?.messages ?? []).map(({ info }) => info);
    const fill = findLatestContextFill(messages);
    if (!id || !fill) return undefined;
    const { context } = resolveContextLimits({
      answeringModelKey: findAnsweringModelKey(messages),
      sessionModelKey: findSessionModelKey(shown?.session ?? undefined),
      fallbackLimit: fallbackLimit(),
      providers: providers(),
    });
    return {
      contextReading: {
        sessionId: id,
        fill: fill.state === "measured" ? { state: "measured", totalTokens: fill.totalTokens } : { state: "compacted" },
        limit: context > 0 ? context : DEFAULT_CONTEXT_LIMIT,
      },
      totalCost: cost(),
    };
  });
}
