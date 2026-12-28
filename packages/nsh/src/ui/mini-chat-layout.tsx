import { cleanup, effect, signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import { toContextUsageReading } from "@/components/ui/contextUsageReading";
import type { SessionContextUsage } from "@/stores/types/sessionTypes";

import { direction, getInlineStartSide, t } from "../lib/i18n";
import { formatMoney } from "../lib/money";
import { Button } from "./button";
import { ChatContainer } from "./chat-container";
import { ContextUsageDisplay } from "./context-usage-display/context-usage-display";
import { GuestHosts } from "./guest-hosts";
import { HeaderPlaceMark } from "./header-place-mark";
import { Icon } from "./icon";
import { SessionSwitcherDropdown } from "./session-switcher-dropdown";
import type { SessionSwitcherDropdownProps } from "./session-switcher-dropdown";
import { ThemeBackdrop } from "./theme-backdrop";
import { Tooltip } from "./tooltip";
import { WindowsWindowControls } from "./windows-window-controls";

type MiniChatMode = "session" | "draft";
type FocusMainRequest = { sessionId: string; directory: string } | { mode: "draft"; directory: string; projectId: string | null };
type SessionPlace = { openDirectory: string | null; projectLabel: string | null; branchLabel: string | null };

export type MiniChatLayoutProps = {
  mode: MiniChatMode;
  autoOpenDraft?: boolean;
  unavailable?: boolean;
  testID?: string;
  direction?: "ltr" | "rtl";
  macosMajor?: number;
  windowControlsLayout?: { usesFramelessChrome: boolean; side: "left" | "right" };
  session?: { title?: string | null; directory?: string | null } | null;
  currentSessionId?: string | null;
  currentDirectory?: string | null;
  draftOpen?: boolean;
  draftProjectId?: string | null;
  isChatContext?: boolean;
  sessionPlace?: SessionPlace | null;
  contextUsage?: SessionContextUsage | null;
  readPinned?: () => Promise<boolean | null>;
  setPinned?: (pinned: boolean) => Promise<void>;
  focusMain?: (request: FocusMainRequest) => Promise<boolean>;
  closeCurrentWindow?: () => void;
  followZonePlacement?: () => () => void;
  renderChatInput?: Parameters<typeof ChatContainer>[0]["renderChatInput"];
  unavailableTestID?: string;
  body?: JSX.Element;
  sessionSwitcher?: Pick<SessionSwitcherDropdownProps, "sources" | "open" | "onOpenChange" | "currentSessionId" | "onSelectSession">;
};

const part = (root: string | undefined, name: string) => root ? `${root}-${name}` : undefined;
type UsageStrings = Parameters<typeof ContextUsageDisplay>[0]["strings"];
const USAGE_FIELDS = {
  usedTokens: "contextUsage.mobile.usedTokens", contextLimit: "contextUsage.mobile.contextLimit",
  outputLimit: "contextUsage.mobile.outputLimit", cost: "contextUsage.mobile.cost", usage: "contextUsage.mobile.usage",
} as const;
const contextStrings = (): UsageStrings => ({
  label: t("contextUsage.aria.label"),
  title: t("contextUsage.mobile.title"),
  close: t("dialog.common.actions.close"),
  compacted: t("contextUsage.compacted.description"),
  field: (name) => t(USAGE_FIELDS[name]),
  tooltip: (name, value) => {
    switch (name) {
      case "usedTokens": return t("contextUsage.tooltip.usedTokens", { tokens: value });
      case "contextLimit": return t("contextUsage.tooltip.contextLimit", { tokens: value });
      case "outputLimit": return t("contextUsage.tooltip.outputLimit", { tokens: value });
      case "cost": return t("contextUsage.tooltip.cost", { cost: value });
      case "usage": return value;
    }
  },
  money: formatMoney,
});

function MiniChatHeader(props: MiniChatLayoutProps) {
  const pinned = signal(true);
  let confirmedPinned = true;
  let revision = 0;
  let writes = Promise.resolve();
  let active = true;
  cleanup(() => { active = false; });
  effect(() => {
    const read = props.readPinned;
    if (!read) return;
    let listening = true;
    const requested = revision;
    void read().then((value) => {
      if (!listening || requested !== revision || value === null) return;
      confirmedPinned = value;
      pinned.set(value);
    }, () => {});
    return () => { listening = false; };
  });
  const togglePinned = () => {
    const desired = !pinned();
    const request = ++revision;
    const write = props.setPinned;
    pinned.set(desired);
    writes = writes.then(async () => {
      if (!active || !write) return;
      try {
        await write(desired);
        confirmedPinned = desired;
      } catch {
        if (active && request === revision) pinned.set(confirmedPinned);
      }
    });
  };
  const openMain = async () => {
    const sessionId = props.currentSessionId;
    const focus = props.focusMain;
    if (!focus) return;
    const isChat = props.isChatContext === true;
    const request: FocusMainRequest = sessionId
      ? { sessionId, directory: props.session?.directory ?? props.currentDirectory ?? "" }
      : { mode: "draft", directory: isChat ? "" : props.sessionPlace?.openDirectory || props.currentDirectory || "", projectId: isChat ? null : props.draftProjectId ?? null };
    const focused = await focus(request).catch(() => false);
    if (focused && active) props.closeCurrentWindow?.();
  };
  const title = () => (props.currentSessionId ? props.session?.title?.trim() : "") || t(props.draftOpen || props.mode === "draft" ? "miniChat.header.newSession" : "miniChat.header.session");
  const textDirection = () => props.direction ?? direction();
  const hasMacLights = () => Number.isFinite(props.macosMajor) && (props.macosMajor ?? 0) > 0;
  const controlSide = () => props.windowControlsLayout?.side ?? "right";
  const frameless = () => props.windowControlsLayout?.usesFramelessChrome === true;
  const controlsAtStart = () => frameless() && controlSide() === getInlineStartSide(textDirection());
  const controlsAtEnd = () => frameless() && !controlsAtStart();
  const heightClass = () => frameless() ? "h-12" : !hasMacLights() ? "min-h-14" : (props.macosMajor ?? 0) >= 26 ? "h-11" : (props.macosMajor ?? 0) <= 15 ? "h-14" : "";
  const contextUsage = () => props.currentSessionId ? props.contextUsage : null;
  const pinLabel = () => t(pinned() ? "miniChat.actions.unpinAria" : "miniChat.actions.pinAria");
  return (
    <View testID={part(props.testID, "header")} desktop={{ windowDrag: true }} class={`relative shrink-0 flex-row items-center gap-3 ${heightClass()}`}
      style={{ paddingLeft: hasMacLights() ? 88 : textDirection() === "rtl" && controlsAtEnd() ? 0 : 12, paddingRight: textDirection() === "ltr" && controlsAtEnd() ? 0 : 12 }}>
      {controlsAtStart() ? <WindowsWindowControls visible position={controlSide()} /> : null}
      <SessionSwitcherDropdown recentOnly testID={part(props.testID, "switcher")}
        sources={props.sessionSwitcher?.sources} open={props.sessionSwitcher?.open} onOpenChange={props.sessionSwitcher?.onOpenChange}
        currentSessionId={props.sessionSwitcher?.currentSessionId} onSelectSession={props.sessionSwitcher?.onSelectSession}>
        <View testID={part(props.testID, "switch-session")} role="button" desktop={{ windowDrag: false }} accessibilityLabel={t("sessions.switcher.openAria")}
          class="min-w-0 max-w-full shrink flex-col items-start rounded-md px-1 py-0.5 text-start transition-colors hover:bg-interactive-hover/60 focus-visible:bg-interactive-hover/60">
          <Text testID={part(props.testID, "title")} style={{ writingDirection: "auto", textAlign: "start" }} class="max-w-full truncate text-[14px] font-normal leading-tight text-foreground">{title()}</Text>
          {props.isChatContext ? null : (
            <View class="min-w-0 max-w-full flex-row items-center gap-1.5 text-[10.5px] font-normal leading-tight text-muted-foreground">
              <Text class="min-w-0 shrink truncate">{props.sessionPlace?.projectLabel ?? ""}</Text>
              <HeaderPlaceMark directory={props.sessionPlace?.openDirectory || null} branch={props.sessionPlace?.branchLabel ?? null} draft={false} />
            </View>
          )}
        </View>
      </SessionSwitcherDropdown>
      <View class="h-full min-w-0 flex-1" />
      {(() => {
        const usage = contextUsage();
        return usage ? (
          <ContextUsageDisplay testID={part(props.testID, "usage")} reading={toContextUsageReading(usage)}
            contextLimit={usage.contextLimit} outputLimit={usage.outputLimit ?? 0} hideIcon showPercentIcon
            class="h-9 shrink-0 ps-1 pe-1" valueClass="font-semibold leading-none" percentIconClass="size-[1.125rem]" strings={contextStrings()} />
        ) : null;
      })()}
      <Tooltip content={<Text>{t(pinned() ? "miniChat.actions.unpin" : "miniChat.actions.pin")}</Text>}>
        <Button testID={part(props.testID, "pin")} variant="ghost" size="icon" onPress={togglePinned} accessibilityLabel={pinLabel()}>
          <Icon name={pinned() ? "pushpin-2-fill" : "pushpin-2"} accessibilityElementsHidden />
        </Button>
      </Tooltip>
      <Tooltip content={<Text>{t("miniChat.actions.openMain")}</Text>}>
        <Button testID={part(props.testID, "main")} variant="ghost" size="icon" onPress={() => void openMain()} accessibilityLabel={t("miniChat.actions.openMainAria")}>
          <Icon name="external-link" class="size-4" accessibilityElementsHidden />
        </Button>
      </Tooltip>
      <WindowsWindowControls visible={controlsAtEnd()} position={controlSide()} />
    </View>
  );
}

export function MiniChatLayout(props: MiniChatLayoutProps) {
  effect(() => props.followZonePlacement?.());
  return (
    <View testID={props.testID} style={{ direction: props.direction }} class="relative h-full min-h-0 flex-col overflow-hidden bg-background text-foreground">
      <ThemeBackdrop />
      <MiniChatHeader {...props} />
      <View role="region" class="relative min-h-0 flex-1">
        {props.unavailable ? (
          <View testID={props.unavailableTestID} class="h-full items-center justify-center px-6 text-center">
            <View class="max-w-sm rounded-lg border border-interactive-border bg-surface-elevated px-4 py-3">
              <Text class="text-center text-[13.5px] leading-[20px] font-medium text-foreground">{t("miniChat.unavailable.title")}</Text>
              <Text class="mt-1 text-center text-[13.5px] leading-[20px] text-muted-foreground">{t("miniChat.unavailable.description")}</Text>
            </View>
          </View>
        ) : props.body ?? (
          <ChatContainer
            autoOpenDraft={props.autoOpenDraft ?? false}
            chatSurfaceMode="mini-chat"
            draftOpen={props.draftOpen}
            currentSelection={props.currentSessionId ? { sessionId: props.currentSessionId, directory: props.session?.directory ?? props.currentDirectory ?? null } : null}
            renderChatInput={props.renderChatInput}
          />
        )}
      </View>
      <GuestHosts />
    </View>
  );
}
