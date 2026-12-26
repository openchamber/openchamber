import { signal, Text, View } from "nsh";

import { useContextWindowStore } from "@/lib/contextWindow/store";
import { openMobileWorkspace } from "@/lib/mobileWorkspaceTabs";
import { shownContextModes } from "@/lib/workspace/zones";
import { normalizeContextPanelDirectoryKey, useUIStore } from "@/stores/useUIStore";

import { t } from "../../lib/i18n";
import { select, snapshot, track } from "../../state/bind";
import { leadActivity } from "../../state/lead-chat";
import { cx } from "../../ui/class-names";
import { Dialog, DialogContent } from "../../ui/dialog/dialog";
import { LEAD_META, LEAD_MICRO } from "../../ui/lead-section";
import { rowTooltip } from "../../ui/row-tooltip";
import { leadDigest, type LeadTarget } from "./lead-digest";
import { LeadPanel } from "./lead-panel";
import { agentsShownFor, leadTarget, leadTargetKey } from "./lead-view";

export function LeadStrip(props: { sessionId: string | null; directory: string | null | undefined; standalone?: boolean; testID?: string }) {
  const target = leadTarget(() => props.sessionId, () => props.directory);
  return (
    <Each of={[target()]} key={leadTargetKey}>
      {(shown) => {
        const current = shown();
        return current ? <LeadEntry testID={props.testID} {...current} standalone={props.standalone} /> : null;
      }}
    </Each>
  );
}

function LeadEntry(props: LeadTarget & { standalone?: boolean; testID?: string }) {
  const target: LeadTarget = { sessionId: props.sessionId, directory: props.directory, owner: props.owner };
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const panelDirectory = normalizeContextPanelDirectoryKey(target.directory);
  const mobile = select(useUIStore, (state) => state.isMobile);
  const detached = select(useContextWindowStore, (state) => state.detached);
  const dialog = signal(false);
  const state = leadDigest(target, () => !dialog());
  const inDialog = () => props.standalone === true || (detached() && !mobile());
  const panelOpen = () => {
    const ui = track(useUIStore);
    return shownContextModes(ui.contextPanelByDirectory[panelDirectory], ui.contextSurfaceZones).has("subagents");
  };
  const open = () => dialog() || (!inDialog() && !mobile() && panelOpen() && agentsShownFor() !== target.owner);
  const openOverview = () => {
    agentsShownFor.set(null);
    if (inDialog()) dialog.set(true);
    else if (mobile()) { if (!openMobileWorkspace({ tab: "lead" })) dialog.set(true); }
    else if (!panelOpen()) snapshot(useUIStore).openContextSurface(panelDirectory, "subagents");
  };
  const activity = () => leadActivity() === target.owner;
  const waiting = () => state.openQuestions().length;
  const needsYou = () => (waiting() === 1 ? t("chat.leadDigest.needsYouOne") : t("chat.leadDigest.needsYouMany", { count: waiting() }));
  const label = () => t("sessions.sidebar.run.menu.openOverview");
  return (
    <>
      <View class={cx("relative z-20 min-w-0 shrink-0 flex-row items-center justify-between gap-1 px-2.5", mobile() ? "h-9" : "h-7")}>
        <View
          testID={props.testID}
          role="button"
          accessibilityLabel={waiting() > 0 ? `${label()} · ${needsYou()}` : label()}
          accessibilityState={{ expanded: open() }}
          onPress={openOverview}
          class="h-full min-w-0 flex-row items-center gap-1.5 px-1.5 text-muted-foreground hover:text-foreground focus-visible:text-foreground"
        >
          <Text class={cx(LEAD_META, "truncate")}>{label()}</Text>
          <If when={waiting() > 0}>
            <Text testID={id("waiting")} tooltip={rowTooltip(needsYou())} class={cx(LEAD_MICRO, "shrink-0 text-status-warning")}>{waiting()}</Text>
          </If>
        </View>
        <View class="h-full shrink-0 flex-row items-center">
          <ViewChoice testID={id("chat")} label={t("layout.mainTab.chat")} pressed={!activity()} onPress={() => leadActivity.set(null)} />
          <Text accessibilityElementsHidden class={cx(LEAD_META, "text-muted-foreground")}>/</Text>
          <ViewChoice testID={id("activity")} label={t("references.picker.preview.activity")} pressed={activity()} onPress={() => leadActivity.set(target.owner)} />
        </View>
      </View>
      <Dialog open={dialog()} onOpenChange={dialog.set}>
        <DialogContent testID={id("dialog")} accessibilityLabel={t("overview.title")} autoFocus={false} class="h-[85%] gap-0 overflow-hidden p-0">
          <LeadPanel testID={id("panel")} place="dialog" {...target} onLeave={() => dialog.set(false)} />
        </DialogContent>
      </Dialog>
    </>
  );
}

function ViewChoice(props: { label: string; pressed: boolean; onPress: () => void; testID?: string }) {
  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={props.label}
      accessibilityState={{ pressed: props.pressed }}
      onPress={() => { if (!props.pressed) props.onPress(); }}
      class={cx("group/view h-full min-w-0 cursor-pointer items-center justify-center px-1.5 hover:text-foreground", props.pressed ? "text-foreground" : "text-muted-foreground")}
    >
      <Text class={cx(LEAD_META, "whitespace-nowrap underline-offset-4 group-focus-visible/view:underline")}>{props.label}</Text>
    </View>
  );
}
