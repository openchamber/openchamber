import { effect, safeAreaInsets, signal, Text, untracked, View } from "nsh";
import type { JSX, ViewRef } from "nsh";
import type { Session } from "@/lib/opencode/model";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { t } from "../lib/i18n";
import { Icon } from "./icon";
import { MOBILE_HEADER_BUTTON_CLASS } from "./mobile-header/mobile-header";
import { MobileSessionMetadataButton } from "./mobile-session-metadata";
import type { MobileSessionMetadataButtonProps } from "./mobile-session-metadata";
import { MobileSessionSwitcher } from "./mobile-session-switcher";
import type { MobileSessionSwitcherProps } from "./mobile-session-switcher";

type MetadataPassThrough = Omit<MobileSessionMetadataButtonProps, "open" | "onOpenChange" | "currentSessionId" | "effectiveDirectory" | "isNewSessionDraftOpen" | "testID">;
type SwitcherPassThrough = Omit<MobileSessionSwitcherProps, "open" | "onClose" | "anchorRef" | "testID">;

export type MobileHeaderProps = {
  covered?: boolean;
  sessionsButton?: (node: ViewRef | null) => void;
  onOpenSessions: () => void;
  onOpenWorkspace: () => void;
  compactTitle?: boolean;
  currentDirectory?: string | null;
  liveSessionTitle?: string | null;
  hasUncommittedChanges?: boolean;
  runTitle?: string | null;
  metadataProps?: MetadataPassThrough;
  onMetadataOpenChange?: (open: boolean) => void;
  switcherProps?: SwitcherPassThrough;
  onSwitcherOpenChange?: (open: boolean) => void;
  testID?: string;
};

const selectSessionTitle = (session: Session | undefined) => session?.title?.trim() || null;

export function MobileHeader(props: MobileHeaderProps): JSX.Element {
  const insets = safeAreaInsets();
  const metadataOpen = signal(false);
  const switcherOpen = signal(false);
  const titleRef = signal<ViewRef | null>(null);
  const part = (suffix: string) => (props.testID ? `${props.testID}-${suffix}` : undefined);

  const currentSessionId = () => useSessionUIStore((state) => state.currentSessionId);
  const currentSessionDirectory = () => {
    const sessionId = currentSessionId();
    return useSessionUIStore((state) => (sessionId ? state.getDirectoryForSession(sessionId) : null));
  };
  const effectiveDirectory = () => currentSessionDirectory() || props.currentDirectory || null;
  const liveSessionTitle = () => props.liveSessionTitle ?? null;
  const isNewSessionDraftOpen = () => useSessionUIStore((state) => Boolean(state.newSessionDraft?.open));
  const hasUncommittedChanges = () => props.hasUncommittedChanges === true;
  const runOverviewKey = () => useUIStore((state) => state.runOverviewKey);
  const globalSessionTitle = () => {
    const sessionId = currentSessionId();
    const live = liveSessionTitle();
    const run = runOverviewKey();
    return useGlobalSessionsStore((state) => (
      sessionId && live === null && !run ? selectSessionTitle(state.entityById.get(sessionId)) : null
    ));
  };
  const primaryLabel = () => (runOverviewKey() ? props.runTitle ?? null : null)
    || liveSessionTitle()
    || globalSessionTitle()
    || (currentSessionId() ? t("mobile.sessions.untitled") : t("sessions.switcher.draftTitle"));

  effect(() => {
    currentSessionId();
    effectiveDirectory();
    metadataOpen.set(false);
    switcherOpen.set(false);
  });

  effect(() => {
    const open = switcherOpen();
    untracked(() => props.onSwitcherOpenChange?.(open));
  });
  effect(() => {
    const open = metadataOpen();
    untracked(() => props.onMetadataOpenChange?.(open));
  });

  const handleOpenSessions = () => {
    metadataOpen.set(false);
    switcherOpen.set(false);
    props.onOpenSessions();
  };

  const handleMetadataOpenChange = (value: boolean | ((open: boolean) => boolean)) => {
    const next = value === true || value === false ? value : value(metadataOpen());
    if (next) switcherOpen.set(false);
    metadataOpen.set(next);
  };

  const toggleSwitcher = () => {
    const next = !switcherOpen();
    if (next) metadataOpen.set(false);
    switcherOpen.set(next);
  };

  const handleOpenWorkspace = () => {
    metadataOpen.set(false);
    switcherOpen.set(false);
    props.onOpenWorkspace();
  };

  return (
    <>
      <View
        testID={props.testID}
        class="relative z-30 shrink-0 flex-row items-center gap-1 bg-background/80 backdrop-blur-[8px]"
        accessibilityElementsHidden={props.covered}
        style={{ paddingTop: insets().top }}
      >
        <View testID={part("bar")} class="h-14 w-full flex-row items-center gap-1 px-2">
          <View
            testID={part("sessions")}
            ref={(node) => props.sessionsButton?.(node)}
            role="button"
            class={MOBILE_HEADER_BUTTON_CLASS}
            accessibilityLabel={t("mobile.sessions.openSheetAria")}
            onPress={handleOpenSessions}
          >
            <Icon name="list-unordered" class="size-5" />
          </View>

          <View
            testID={part("title")}
            ref={(ref) => titleRef.set(ref)}
            role="button"
            class={`min-w-0 flex-row items-center rounded-lg px-2 py-1.5 transition-colors active:bg-interactive-active focus-visible:ring-2 focus-visible:ring-ring ${props.compactTitle ? "shrink" : "flex-1"}`}
            accessibilityLabel={t("sessions.switcher.openAria")}
            accessibilityState={{ expanded: switcherOpen(), hasPopup: true }}
            onPress={toggleSwitcher}
          >
            <View class="min-w-0 flex-1 flex-row items-center gap-1">
              <Text
                testID={part("label")}
                class="min-w-0 shrink truncate text-start text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-medium text-foreground"
                style={{ writingDirection: "auto", textAlign: "start" }}
              >
                {primaryLabel()}
              </Text>
              <Icon name="arrow-down-s" class={`size-4 shrink-0 text-muted-foreground ${switcherOpen() ? "rotate-180" : ""} transition-transform duration-150`} />
            </View>
          </View>

          {props.compactTitle ? <View testID={part("spacer")} class="min-w-0 flex-1" /> : null}

          {runOverviewKey() ? null : (
            <MobileSessionMetadataButton
              contextLimit={props.metadataProps?.contextLimit}
              contextFill={props.metadataProps?.contextFill}
              usageGroups={props.metadataProps?.usageGroups}
              usageDisplayMode={props.metadataProps?.usageDisplayMode}
              isUsageLoading={props.metadataProps?.isUsageLoading}
              isUsageStale={props.metadataProps?.isUsageStale}
              timeFormatPreference={props.metadataProps?.timeFormatPreference}
              isTabletLayout={props.metadataProps?.isTabletLayout}
              formatQuotaWindowValueLabel={props.metadataProps?.formatQuotaWindowValueLabel}
              formatQuotaResetLabel={props.metadataProps?.formatQuotaResetLabel}
              formatQuotaResetRelative={props.metadataProps?.formatQuotaResetRelative}
              resetDisplay={props.metadataProps?.resetDisplay}
              viewport={props.metadataProps?.viewport}
              testID={part("metadata")}
              open={metadataOpen()}
              onOpenChange={handleMetadataOpenChange}
              currentSessionId={currentSessionId()}
              effectiveDirectory={effectiveDirectory()}
              isNewSessionDraftOpen={isNewSessionDraftOpen()}
            />
          )}

          <View
            testID={part("workspace")}
            role="button"
            class={MOBILE_HEADER_BUTTON_CLASS}
            accessibilityLabel={hasUncommittedChanges()
              ? t("mobile.header.openWorkspaceWithChangesAria")
              : t("mobile.header.openWorkspaceAria")}
            onPress={handleOpenWorkspace}
          >
            <Icon name="pencil-ruler-2" class="size-5" />
            {hasUncommittedChanges() ? (
              <View
                testID={part("changes-dot")}
                class="absolute end-1.5 top-1.5 size-2.5 rounded-full border-2 border-background bg-status-warning"
                accessibilityElementsHidden
              />
            ) : null}
          </View>
        </View>
      </View>
      <MobileSessionSwitcher
        items={props.switcherProps?.items}
        isTabletLayout={props.switcherProps?.isTabletLayout}
        anchorLeft={props.switcherProps?.anchorLeft}
        rowState={props.switcherProps?.rowState}
        useRowState={props.switcherProps?.useRowState}
        timeLabel={props.switcherProps?.timeLabel}
        onShown={() => props.switcherProps?.onShown?.()}
        testID={part("switcher")}
        open={switcherOpen()}
        onClose={() => switcherOpen.set(false)}
        anchorRef={titleRef}
      />
    </>
  );
}
