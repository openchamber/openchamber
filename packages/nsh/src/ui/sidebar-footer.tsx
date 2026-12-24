import { cleanup, computed, effect, Image, inputModality, keymap, platform, signal, Text, View } from "nsh";
import type { Point } from "nsh";

import { t } from "../lib/i18n";
import { TooltipLabelWithShortcut } from "./action-toolbar/action-toolbar";
import { DesktopInstanceMenu } from "./desktop-instance-menu";
import { FOCUS_FILL } from "./focus";
import { icons } from "./icons";
import { TooltipContent } from "./tooltip";

export type SidebarFooterProps = {
  onOpenSettings: () => void;
  onOpenUpdate: () => void;
  showRuntimeButtons?: boolean;
  showUpdateButton?: boolean;
  isDesktopRemote?: boolean;
  settingsShortcut?: string;
  desktopInstanceMenuProps?: Omit<Parameters<typeof DesktopInstanceMenu>[0], "class">;
  testID?: string;
};

const DEFAULT_SETTINGS_SHORTCUT = platform.os === "macos" ? "⌘ + ," : "Ctrl + ,";
const BUTTON_CLASS = "h-6 w-6 min-w-0 flex-row items-center justify-center rounded-[7px] max-[1025px]:pointer-coarse:min-h-9 max-[1025px]:pointer-coarse:min-w-9 focus-visible:ring-2 focus-visible:ring-ring";
const SETTINGS_CLASS = "text-muted-foreground hover:bg-interactive-hover/50 hover:text-foreground";
const UPDATE_CLASS = "text-status-info hover:bg-status-info-background hover:text-status-info";
const INSTANCE_CLASS = `ms-auto inline-flex h-6 min-w-0 max-w-[12rem] flex-row items-center gap-1.5 rounded-[7px] px-2 text-muted-foreground hover:bg-interactive-hover/50 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring ${FOCUS_FILL}`;

function FooterAction(props: {
  testID?: string;
  kind: "settings" | "update";
  label: string;
  shortcut?: string;
  onPress: () => void;
}) {
  const hint = signal<"hover" | "focus" | "touch" | null>(null);
  const underPointer = signal(false);
  let holdTimer: ReturnType<typeof setTimeout> | undefined;
  let hideTimer: ReturnType<typeof setTimeout> | undefined;
  let start: Point | undefined;
  let suppressPress = false;

  const clearTimers = () => {
    clearTimeout(holdTimer);
    clearTimeout(hideTimer);
  };

  const close = () => {
    clearTimers();
    start = undefined;
    suppressPress = false;
    hint.set(null);
  };

  cleanup(clearTimers);
  effect(() => {
    if (hint() !== null) return keymap.bind("escape", () => hint.set(null), { when: "always", overFocused: true });
  });

  const endTouch = () => {
    if (!start) return;
    start = undefined;
    clearTimeout(holdTimer);
    if (suppressPress) hideTimer = setTimeout(close, 1600);
  };

  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={props.label}
      class={`${BUTTON_CLASS} ${props.kind === "settings" ? SETTINGS_CLASS : UPDATE_CLASS} ${underPointer() ? FOCUS_FILL : "focus-visible:bg-interactive-hover"}`}
      onMouseEnter={() => underPointer.set(true)}
      onMouseLeave={() => underPointer.set(false)}
      onPress={() => {
        if (suppressPress) {
          suppressPress = false;
          return;
        }
        close();
        props.onPress();
      }}
      onFocus={() => {
        if (inputModality() !== "pointer") hint.set("focus");
      }}
      onBlur={() => {
        if (hint() === "focus") close();
      }}
      onTouchStart={(event) => {
        if (event.pointerType === "mouse") return;
        close();
        start = { x: event.pageX, y: event.pageY };
        holdTimer = setTimeout(() => {
          suppressPress = true;
          hint.set("touch");
        }, 600);
      }}
      onTouchMove={(event) => {
        if (start && (Math.abs(start.x - event.pageX) > 10 || Math.abs(start.y - event.pageY) > 10)) endTouch();
      }}
      onTouchEnd={endTouch}
      onTouchCancel={endTouch}
      tooltip={
        <TooltipContent
          testID={props.testID ? `${props.testID}-tooltip` : undefined}
          side="top"
          sideOffset={4}
          delay={400}
          open={hint() !== null}
          onOpenChange={(open) => {
            if (hint() === null || hint() === "hover") hint.set(open ? "hover" : null);
          }}
        >
          {props.shortcut
            ? <TooltipLabelWithShortcut label={props.label} shortcut={props.shortcut} />
            : <Text>{props.label}</Text>}
        </TooltipContent>
      }
    >
      <Image
        testID={props.testID ? `${props.testID}-icon` : undefined}
        src={icons[props.kind === "settings" ? "settings-3" : "download"]}
        class="size-4 shrink-0 tint-current"
        accessibilityElementsHidden
      />
    </View>
  );
}

export function SidebarFooter(props: SidebarFooterProps) {
  // Keep the pressed DOM node mounted when startup recomputes unchanged flags.
  const showRuntime = computed(() => props.showRuntimeButtons ?? true);
  const showUpdate = computed(() => props.showUpdateButton ?? true);
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  return () => showRuntime() || showUpdate() ? (
    <View testID={props.testID} class="shrink-0 flex-row items-center justify-start gap-1 px-2.5 py-2">
      {showRuntime() ? (
        <FooterAction
          testID={id("settings")}
          kind="settings"
          label={t("sessions.sidebar.footer.actions.settings")}
          shortcut={props.settingsShortcut ?? DEFAULT_SETTINGS_SHORTCUT}
          onPress={props.onOpenSettings}
        />
      ) : null}
      {showUpdate() ? (
        <FooterAction
          testID={id("update")}
          kind="update"
          label={t(props.isDesktopRemote ? "sessions.sidebar.footer.actions.updateApp" : "sessions.sidebar.footer.actions.update")}
          onPress={props.onOpenUpdate}
        />
      ) : null}
      {showRuntime() ? <DesktopInstanceMenu {...props.desktopInstanceMenuProps} class={INSTANCE_CLASS} /> : null}
    </View>
  ) : null;
}
