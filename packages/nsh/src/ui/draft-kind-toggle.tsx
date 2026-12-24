import { cleanup, effect, inputModality, keymap, platform, signal, Text, View } from "nsh";

import { useSessionUIStore } from "@/sync/session-ui-store";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { TooltipContent } from "./tooltip";

export type DraftKindToggleProps = {
  compact?: boolean;
  isVSCodeRuntime?: boolean;
  setDraftLead?: (lead: boolean) => void;
  shortcut?: string;
  testID?: string;
};

const defaultShortcut = platform.os === "macos" ? "⌘ + ⇧ + ⌥ + L" : "Ctrl + Shift + Alt + L";
const touch = platform.idiom === "phone" || platform.idiom === "pad";
const needsKeyboardHint = platform.os === "macos" || platform.os === "ios";
const optionClass = (active: boolean) =>
  `h-7 max-[1025px]:pointer-coarse:min-h-9 max-[1025px]:pointer-coarse:min-w-9 shrink-0 items-center justify-center whitespace-nowrap cursor-pointer rounded-sm px-0.5 transition-colors focus-visible:bg-interactive-hover ${active ? "text-foreground" : "text-muted-foreground hover:text-foreground"}`;

function DraftKindOptions(props: DraftKindToggleProps) {
  const lead = select(useSessionUIStore, (state) => state.newSessionDraft.lead === true);
  const description = () => t("chat.draftKind.leadTooltip");
  const shortcut = () => props.shortcut ?? defaultShortcut;
  const part = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;
  const hint = signal<"automatic" | "keyboard" | "touch" | null>(null);
  let closeTimer: ReturnType<typeof setTimeout> | undefined;

  const closeHint = () => {
    clearTimeout(closeTimer);
    hint.set(null);
  };
  cleanup(() => clearTimeout(closeTimer));
  effect(() => {
    if (hint() !== null) return keymap.bind("escape", closeHint, { when: "always", overFocused: true });
  });

  return (
    <View
      testID={props.testID}
      role="group"
      accessibilityLabel={t("chat.draftKind.label")}
      class={`flex-row shrink-0 items-center gap-0.5 px-1 ${props.compact ? "text-[16px] leading-[23px] font-medium" : "text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]"}`}
    >
      <View
        testID={part("session")}
        role="button"
        accessibilityLabel={t("chat.draftKind.session")}
        accessibilityState={{ pressed: !lead() }}
        onPress={() => props.setDraftLead?.(false)}
        class={optionClass(!lead())}
      >
        <Text>{t("chat.draftKind.session")}</Text>
      </View>
      <Text accessibilityElementsHidden class="text-muted-foreground/60">/</Text>
      <View
        testID={part("lead")}
        role="button"
        accessibilityLabel={t("chat.draftKind.lead")}
        accessibilityDescription={description()}
        accessibilityState={{ pressed: lead() }}
        onPress={() => {
          closeHint();
          props.setDraftLead?.(true);
        }}
        class={optionClass(lead())}
        onFocus={needsKeyboardHint ? () => {
          if (inputModality() === "keyboard") hint.set("keyboard");
        } : undefined}
        onBlur={needsKeyboardHint ? () => {
          if (hint() === "keyboard") closeHint();
        } : undefined}
        delayLongPress={touch ? 600 : undefined}
        onLongPress={touch ? () => {
          clearTimeout(closeTimer);
          hint.set("touch");
        } : undefined}
        onPressUp={touch ? () => {
          if (hint() === "touch") {
            clearTimeout(closeTimer);
            closeTimer = setTimeout(closeHint, 1600);
          }
        } : undefined}
        tooltip={
          <TooltipContent
            testID={part("tooltip")}
            side="top"
            sideOffset={8}
            class="max-w-80 text-balance font-normal"
            open={hint() !== null}
            onOpenChange={(open) => {
              if (hint() === null || hint() === "automatic") hint.set(open ? "automatic" : null);
            }}
          >
            <Text>{description()}</Text>
            {shortcut() ? <Text class="mt-1 text-muted-foreground">{shortcut()}</Text> : null}
          </TooltipContent>
        }
      >
        <Text>{t("chat.draftKind.lead")}</Text>
      </View>
    </View>
  );
}

export function DraftKindToggle(props: DraftKindToggleProps) {
  return () => props.isVSCodeRuntime ? null : <DraftKindOptions {...props} />;
}
