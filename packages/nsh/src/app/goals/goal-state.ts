import { computed, effect, platform, untracked, type Accessor } from "nsh";

import { opencodeClient } from "@/lib/opencode/client";
import { getSessionGoal } from "@/lib/sessionGoalMetadata";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { selectSafetyNetAvailable, useRoutingStore } from "@/stores/useRoutingStore";
import { selectSmallModelAvailability, useSmallModelStore } from "@/stores/useSmallModelStore";
import { useUIStore } from "@/stores/useUIStore";

import { select } from "../../state/bind";
import { isSessionBeingCreated } from "../composer/first-sends";
import { captureRuntimeInstance, getRuntimeApiBaseUrl, getRuntimeKey } from "../../state/runtime-switch";
import { sameJson } from "../../state/same-json";

function readGoalRecord(id: string, directory: string | null, signal: AbortSignal) {
  const sameRuntime = captureRuntimeInstance();
  const base = getRuntimeApiBaseUrl();
  const before = useGlobalSessionsStore.getState().entityById.get(id)?.metadata;
  return opencodeClient.getSession(id, directory, signal).then((session) => {
    if (signal.aborted || !sameRuntime() || base !== getRuntimeApiBaseUrl()) return;
    const current = useGlobalSessionsStore.getState();
    const held = current.entityById.get(id);
    if (held?.metadata !== before || (held && sameJson(held.metadata ?? {}, session.metadata ?? {}))) return;
    current.upsertSession({ ...(held ?? session), metadata: session.metadata ?? {} });
  }).catch(() => undefined);
}

export function observeSessionGoal(
  sessionId: Accessor<string | null>,
  directory: Accessor<string | null>,
  active: Accessor<boolean>,
  working: Accessor<boolean>,
) {
  const metadata = select(useGlobalSessionsStore, (state) => {
    const id = sessionId();
    return id ? state.entityById.get(id)?.metadata : undefined;
  });
  const goal = computed(() => getSessionGoal({ metadata: metadata() }));
  let readScope: string | null = null;
  effect(() => {
    const id = sessionId();
    const path = directory();
    const base = getRuntimeApiBaseUrl();
    const runtimeKey = getRuntimeKey();
    const running = working();
    if (!id || !active() || isSessionBeingCreated(id)) {
      readScope = null;
      return;
    }
    const scope = JSON.stringify([runtimeKey, base, id, path]);
    if (scope === readScope && running) return;
    readScope = scope;
    const controller = new AbortController();
    untracked(() => void readGoalRecord(id, path, controller.signal));
    return () => controller.abort();
  });

  if (platform.os === "web") {
    const evaluating = computed(() => active() && !working() && goal()?.status === "active");
    effect(() => {
      const id = sessionId();
      const path = directory();
      void getRuntimeKey();
      void getRuntimeApiBaseUrl();
      if (!id || !evaluating()) return;
      const session = id;
      const controller = new AbortController();
      let timer = setTimeout(refresh, 3000);
      async function refresh() {
        await readGoalRecord(session, path, controller.signal);
        if (!controller.signal.aborted) timer = setTimeout(refresh, 3000);
      }
      return () => {
        clearTimeout(timer);
        controller.abort();
      };
    });
  }
  return goal;
}

export function observeGoalCheckAvailable(directory: Accessor<string | null>, active: Accessor<boolean>) {
  const checker = select(useUIStore, (state) => state.sessionGoalChecker);
  const jevAvailable = select(useRoutingStore, selectSafetyNetAvailable);
  const jevChecks = () => jevAvailable() && checker() === "classifier";
  const smallModelAvailable = select(useSmallModelStore, (state) => selectSmallModelAvailability(state, directory()) !== "unavailable");
  effect(() => {
    if (!active() || jevChecks()) return;
    const path = directory();
    untracked(() => void useSmallModelStore.getState().ensureFresh(path));
  });
  return () => jevChecks() || smallModelAvailable();
}
