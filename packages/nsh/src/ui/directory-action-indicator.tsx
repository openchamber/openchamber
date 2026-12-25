import { cleanup, effect, keymap, platform, signal, Text, View, type Accessor } from "nsh";
import { normalizeTerminalDirectory } from "@/lib/pathNormalization";
import { isActiveProjectActionTab, useTerminalStore } from "@/stores/useTerminalStore";

import { t } from "../lib/i18n";
import { Icon } from "./icon";
import { useMarkOverRowPreview } from "./row-preview";
import { TooltipContent } from "./tooltip";

type Props = {
  directory: string;
  action?: { directory: string; active: Accessor<boolean> };
  class?: string;
  testID?: string;
  tooltipTestID?: string;
};

const touch = platform.idiom === "phone" || platform.idiom === "pad";

function ActiveDirectoryActionMark(props: Omit<Props, "action" | "directory">) {
  const label = () => t("sessions.sidebar.projectAction.active");
  const open = signal(false);
  let releaseTimer: ReturnType<typeof setTimeout> | undefined;
  const close = () => open.set(false);

  cleanup(() => clearTimeout(releaseTimer));
  effect(() => {
    if (open() && !touch) return keymap.bind("escape", close, { when: "always", overFocused: true });
  });

  return (
    <View
      {...useMarkOverRowPreview()}
      testID={props.testID}
      role="image"
      accessibilityLabel={label()}
      focusable={false}
      class={`size-3.5 shrink-0 items-center justify-center text-status-info ${props.class ?? ""}`}
      delayLongPress={touch ? 600 : undefined}
      onPressDown={touch ? () => clearTimeout(releaseTimer) : undefined}
      onLongPress={touch ? () => open.set(true) : undefined}
      onPressUp={touch ? () => {
        if (open()) releaseTimer = setTimeout(close, 1600);
      } : undefined}
      tooltip={
        <TooltipContent
          testID={props.tooltipTestID}
          side="top"
          sideOffset={6}
          delay={touch ? Infinity : 400}
          open={open()}
          onOpenChange={touch ? undefined : open.set}
        >
          <Text>{label()}</Text>
        </TooltipContent>
      }
    >
      <Icon name="pulse" class="size-3.5" />
    </View>
  );
}

export function DirectoryActionIndicator(props: Props) {
  const active = () => {
    const action = props.action;
    if (action) return action.active();
    const key = normalizeTerminalDirectory(props.directory);
    return useTerminalStore((store) => store.sessions.get(key)?.tabs.some(isActiveProjectActionTab)) === true;
  };
  return (
    <>
      {active() ? (
        <ActiveDirectoryActionMark class={props.class} testID={props.testID} tooltipTestID={props.tooltipTestID} />
      ) : null}
    </>
  );
}
