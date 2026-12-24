import { computed, effect, signal, Text, untracked, View } from "nsh";
import { GUEST_STATUS_SECTION_HEIGHT_DEFAULT, clampStatusSectionHeight } from "@openchamber/sdk";
import type { GuestStatusActionEvent, GuestStatusView } from "@openchamber/sdk";
import { extensionSectionId } from "@/components/chat/work-status/sections";
import { resolveGuestIconName } from "@/lib/guests/icon";
import type { GuestStatusControlBinding } from "@/lib/guests/status-controls";
import type { GuestStatusViewFailure } from "@/lib/guests/status-view";
import type { InstalledGuest } from "@/lib/guests/types";
import { pluginModeFromId } from "@/lib/surfaces/modes";
import { useUIStore } from "@/stores/useUIStore";

import { ErrorBoundary } from "./error-boundary/error-boundary";
import { GuestIcon } from "./guest-rail-icon";
import { PluginPane } from "./plugin-pane";
import { StatusHeaderControls } from "./status-header-controls";
import { GuestStatusViewBody } from "./work-status-guest-view";
import { WorkStatusCollapsibleSection } from "./work-status-primitives";
import { WorkStatusTouch } from "./work-status-touch";
import { t } from "../lib/i18n";

export type ExtensionGuestViewData = {
  view?: GuestStatusView | null;
  failure?: GuestStatusViewFailure | null;
  postAction?: (event: GuestStatusActionEvent) => Promise<{ ok: true } | { ok: false; message: string | null }>;
  refresh?: () => Promise<void>;
  openUrl?: (url: string) => void;
};

export type WorkStatusExtensionSectionProps = {
  guest: InstalledGuest;
  directory: string | null;
  sessionId: string | null;
  onPresence?: (id: string, present: boolean) => void;
  guestIconSrc?: string;
  touch?: boolean;
  guestView?: ExtensionGuestViewData;
  testID?: string;
};

const rememberedHeights = new Map<string, number>();

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

function LoadFailed() {
  return (
    <View class="px-1">
      <Text class="text-[12px] leading-4 text-muted-foreground">{t("contextPanel.plugin.loadFailed")}</Text>
    </View>
  );
}

function ExtensionSectionContent(props: WorkStatusExtensionSectionProps & { sectionId: string }) {
  const defaultExpanded = () => props.guest.statusDefaultExpanded ?? true;
  const expanded = computed(() => useUIStore((state) => state.workStatusExpandedSections[props.sectionId]) ?? defaultExpanded());
  const heightKey = () => `${props.guest.id}@${props.guest.version ?? ""}`;
  const height = signal(
    untracked(() => rememberedHeights.get(heightKey()) ?? clampStatusSectionHeight(props.guest.statusHeight ?? GUEST_STATUS_SECTION_HEIGHT_DEFAULT)),
  );
  const resize = (next: number) => {
    const clamped = clampStatusSectionHeight(next);
    rememberedHeights.set(heightKey(), clamped);
    if (height() !== clamped) height.set(clamped);
  };
  const statusControls = signal<GuestStatusControlBinding | null>(null);
  const summary = signal<string | undefined>(undefined);
  const rememberSummary = (text: string | undefined) => {
    if (useUIStore.getState().workStatusExpandedSections[props.sectionId] ?? defaultExpanded()) summary.set(text);
  };
  const setStatusControls = (binding: GuestStatusControlBinding | null) => statusControls.set(binding);
  const hasAction = computed(() => expanded() && statusControls() !== null);
  const actionLayout = computed(() => (statusControls()?.controls.length ?? 0) >= 3 ? "below" : "inline");
  const activate = (id: string, value?: string) => {
    statusControls()?.dispatch(value === undefined ? { id } : { id, value });
  };
  return (
    <WorkStatusCollapsibleSection
      testID={props.testID}
      touch={props.touch}
      id={props.sectionId}
      title={props.guest.statusTitle ?? props.guest.name}
      iconNode={
        <GuestIcon
          icon={resolveGuestIconName(props.guest.icon)}
          iconSrc={props.guestIconSrc}
          class="size-[0.8125rem] shrink-0 text-muted-foreground"
        />
      }
      defaultExpanded={defaultExpanded()}
      summary={expanded() ? undefined : summary()}
      actionLayout={actionLayout()}
      action={hasAction() ? (
        <StatusHeaderControls
          controls={statusControls()?.controls ?? []}
          layout={actionLayout()}
          touch={props.touch === true}
          testID={part(props.testID, "controls")}
          onActivate={activate}
        />
      ) : undefined}
    >
      <View
        testID={part(props.testID, "body")}
        class={props.guest.statusSource ? undefined : "mx-1 overflow-hidden rounded-md"}
        style={props.guest.statusSource ? undefined : { height: height() }}
      >
        <ErrorBoundary fallback={<LoadFailed />}>
          <If when={props.guest.statusSource} else={
            <PluginPane
              mode={pluginModeFromId(props.guest.id)}
              surface="status"
              item={null}
              onResize={resize}
              statusDirectory={props.directory}
              onStatusControls={setStatusControls}
            />
          }>
            {(source) => (
              <GuestStatusViewBody
                guestId={props.guest.id}
                source={source()}
                directory={props.directory}
                sessionId={props.sessionId}
                onStatusControls={setStatusControls}
                onSummary={rememberSummary}
                view={props.guestView?.view}
                failure={props.guestView?.failure}
                postAction={props.guestView?.postAction}
                refresh={props.guestView?.refresh}
                openUrl={props.guestView?.openUrl}
                touch={props.touch}
              />
            )}
          </If>
        </ErrorBoundary>
      </View>
    </WorkStatusCollapsibleSection>
  );
}

export function WorkStatusExtensionSection(props: WorkStatusExtensionSectionProps) {
  const inTouch = WorkStatusTouch();
  const sectionId = () => extensionSectionId(props.guest.id);
  const visible = () => !props.guest.statusRequiresProject || Boolean(props.directory);
  effect(() => {
    const id = sectionId();
    const present = visible();
    const report = props.onPresence;
    untracked(() => report?.(id, present));
    return () => untracked(() => report?.(id, false));
  });
  const sourceKey = computed(() => {
    const guest = props.guest;
    return guest.statusSource
      ? JSON.stringify([guest.id, guest.storageId, guest.version, guest.revision, guest.statusSource.path, props.directory, props.sessionId])
      : "";
  });
  return (
    <Each of={visible() ? [sourceKey()] : []}>
      {() => (
        <ExtensionSectionContent
          guest={props.guest}
          directory={props.directory}
          sessionId={props.sessionId}
          guestIconSrc={props.guestIconSrc}
          guestView={props.guestView}
          touch={props.touch ?? inTouch}
          testID={props.testID}
          sectionId={sectionId()}
        />
      )}
    </Each>
  );
}
