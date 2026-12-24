import type { PromptOrigin } from "@/lib/opencode/prompt-origin";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";

import { select } from "../state/bind";

export const useOriginTitle = (origin: () => PromptOrigin | undefined) =>
  select(useGlobalSessionsStore, (state) => state.entityById.get(origin()?.sessionID ?? "")?.title?.trim() || undefined);
