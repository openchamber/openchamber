import { cleanup, effect, inputModality, keymap, platform, signal, Text, View } from "nsh";

import { t } from "../lib/i18n";
import { DropdownMenu, DropdownMenuItem } from "./dropdown-menu/dropdown-menu";
import { FOCUS_FILL } from "./focus";
import { Icon } from "./icon";
import { TooltipContent } from "./tooltip";

export type ArchiveAllDropdownProps = {
  onArchiveAll?: () => void;
  defaultOpen?: boolean;
  tooltipOpen?: boolean;
  testID?: string;
};

const needsKeyboardTooltip = platform.os === "macos" || platform.os === "ios";
const touch = platform.idiom === "phone" || platform.idiom === "pad";

export function ArchiveAllDropdown(props: ArchiveAllDropdownProps) {
  const menuOpen = signal(props.defaultOpen ?? false);
  const hint = signal<"native" | "keyboard" | "long-press" | null>(null);
  let longPressTimer: ReturnType<typeof setTimeout> | undefined;
  const closeHint = () => {
    clearTimeout(longPressTimer);
    hint.set(null);
  };
  cleanup(() => clearTimeout(longPressTimer));
  effect(() => {
    if (hint() !== null && !menuOpen()) return keymap.bind("escape", closeHint, { when: "always", passThrough: true });
  });

  const label = () => t("vscodeLayout.actions.archiveAllAria");
  const confirm = () => t("vscodeLayout.actions.archiveAllConfirm");
  const cancel = () => t("vscodeLayout.actions.cancel");
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;

  return (
    <DropdownMenu
      open={menuOpen()}
      onOpenChange={(open) => {
        closeHint();
        menuOpen.set(open);
      }}
      align="end"
      contentClass="min-w-[160px]"
      trigger={
        <View
          testID={props.testID}
          role="button"
          accessibilityLabel={label()}
          class={`size-8 flex-row items-center justify-center p-2 text-muted-foreground hover:text-foreground transition-colors ${FOCUS_FILL}`}
          onFocus={needsKeyboardTooltip ? () => {
            if (!menuOpen() && inputModality() === "keyboard") hint.set("keyboard");
          } : undefined}
          onBlur={needsKeyboardTooltip ? () => {
            if (hint() === "keyboard") closeHint();
          } : undefined}
          delayLongPress={touch ? 600 : undefined}
          onPressDown={closeHint}
          onLongPress={touch ? () => {
            if (!menuOpen()) hint.set("long-press");
          } : undefined}
          onPressUp={touch ? () => {
            if (hint() === "long-press") longPressTimer = setTimeout(closeHint, 1600);
          } : undefined}
          tooltip={
            <TooltipContent
              testID={id("tooltip")}
              side="bottom"
              sideOffset={4}
              delay={500}
              disabled={menuOpen()}
              open={props.tooltipOpen ?? (hint() !== null)}
              onOpenChange={(open) => {
                if (hint() === null || hint() === "native") hint.set(open ? "native" : null);
              }}
            >
              <Text>{label()}</Text>
            </TooltipContent>
          }
        >
          <Icon name="archive" class="h-5 w-4 object-contain" testID={id("icon")} />
        </View>
      }
    >
      <DropdownMenuItem testID={id("confirm")} label={confirm()} accessibilityLabel={confirm()} onSelect={props.onArchiveAll} />
      <DropdownMenuItem testID={id("cancel")} label={cancel()} accessibilityLabel={cancel()} />
    </DropdownMenu>
  );
}
