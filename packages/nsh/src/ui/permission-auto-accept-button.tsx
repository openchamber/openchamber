import { effect, inputModality, keymap, platform, signal, Text, View } from "nsh";
import type { ViewProps } from "nsh";
import type { PermissionModesLock } from "@/stores/usePermissionHookStore";
import type { PermissionMode } from "@/stores/utils/permissionAutoAccept";

import { t } from "../lib/i18n";
import { TooltipLabelWithShortcut } from "./action-toolbar/action-toolbar";
import { cx } from "./class-names";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { TooltipContent } from "./tooltip";

export type PermissionAutoAcceptButtonProps = {
  footerIconButtonClass: string;
  iconSizeClass: string;
  isInteractive: boolean;
  permissionMode: PermissionMode;
  modesLock?: PermissionModesLock | null;
  handlePermissionModeCycle: () => void;
  withTooltip?: boolean;
  shortcut?: string;
  defaultTooltipOpen?: boolean;
  ref?: ViewProps["ref"];
  testID?: string;
};

const MODES = {
  ask: { icon: "shield-user", label: "chat.chatInput.permissionMode.ask", color: "" },
  safety: { icon: "shield-star", label: "chat.chatInput.permissionMode.safety", color: "text-status-success" },
  auto: { icon: "shield-check", label: "chat.chatInput.permissionMode.auto", color: "text-status-info" },
} as const satisfies Record<PermissionMode, { icon: IconName; label: string; color: string }>;

const LOCK_LABELS = {
  pluginMissing: "chat.chatInput.permissionMode.pluginMissing",
  remoteOpenCode: "chat.chatInput.permissionMode.remoteOpenCode",
} as const satisfies Record<PermissionModesLock, string>;

const DEFAULT_SHORTCUT = platform.os === "macos" ? "⌘ + K, A" : "Ctrl + K, A";

export function PermissionAutoAcceptButton(props: PermissionAutoAcceptButtonProps) {
  const reason = signal<"focus" | "hint" | null>(props.defaultTooltipOpen ? "focus" : null);
  const mode = () => MODES[props.permissionMode];
  const label = () => t(props.modesLock ? LOCK_LABELS[props.modesLock] : mode().label);
  const close = () => reason.set(null);

  effect(() => {
    if (!props.withTooltip) {
      close();
    } else if (reason() !== null) {
      return keymap.bind("escape", close, { when: "always" });
    }
  });

  return (
    <View
      ref={props.ref}
      testID={props.testID}
      role="button"
      accessible
      accessibilityLabel={label()}
      class={cx(
        props.footerIconButtonClass,
        "rounded-[7px] hover:bg-transparent",
        "focus-visible:bg-interactive-hover",
        (!props.isInteractive || props.modesLock) ? "opacity-30" : undefined,
      )}
      onPress={() => {
        close();
        props.handlePermissionModeCycle();
      }}
      onFocus={() => {
        if (props.withTooltip && inputModality() === "keyboard") reason.set("focus");
      }}
      onBlur={() => {
        if (reason() === "focus") close();
      }}
      tooltip={props.withTooltip ? (
        <TooltipContent
          testID={props.testID ? `${props.testID}-tooltip` : undefined}
          side="top"
          sideOffset={8}
          open={reason() !== null}
          onOpenChange={(open) => {
            if (reason() !== "focus") reason.set(open ? "hint" : null);
          }}
        >
          <TooltipLabelWithShortcut label={label()} shortcut={props.shortcut ?? DEFAULT_SHORTCUT} />
        </TooltipContent>
      ) : <Text>{label()}</Text>}
    >
      <Icon
        testID={props.testID ? `${props.testID}-icon` : undefined}
        name={mode().icon}
        class={cx(props.iconSizeClass, mode().color)}
      />
    </View>
  );
}
