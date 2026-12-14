import { host, View } from "nsh";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { MobileHeader } from "../../src/ui/mobile-header";
import {
  MOBILE_HEADER_DIRECTORY,
  MOBILE_HEADER_GLOBAL_TITLE,
  MOBILE_HEADER_RUN_KEY,
  MOBILE_HEADER_SESSION,
  mobileHeaderLiveTitle,
  mobileHeaderSession,
  mobileHeaderStates,
  mobileHeaderVariantOf,
} from "../../src/ui/mobile-header.states";
import { probe } from "../probe";

export function MobileHeaderFixture() {
  const variant = mobileHeaderVariantOf(String(host.params.variant ?? ""));
  useGlobalSessionsStore.getState().upsertSession(mobileHeaderSession(MOBILE_HEADER_GLOBAL_TITLE));
  useUIStore.setState({ runOverviewKey: variant === "run" ? MOBILE_HEADER_RUN_KEY : null });
  useSessionUIStore.setState((state) => (variant === "draft"
    ? { currentSessionId: null, currentSessionDirectory: null, newSessionDraft: { ...state.newSessionDraft, open: true } }
    : { currentSessionId: MOBILE_HEADER_SESSION, currentSessionDirectory: MOBILE_HEADER_DIRECTORY }));
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {mobileHeaderStates.map(({ id, width, direction, liveTitle, compactTitle }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <MobileHeader
            testID={id}
            onOpenSessions={probe("sessions")}
            onOpenWorkspace={probe("workspace")}
            compactTitle={compactTitle}
            currentDirectory={MOBILE_HEADER_DIRECTORY}
            liveSessionTitle={variant === "draft" ? null : mobileHeaderLiveTitle(liveTitle)}
            hasUncommittedChanges={variant === "changes"}
          />
        </View>
      ))}
    </View>
  );
}
