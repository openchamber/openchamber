import { cleanup, computed, effect, inputModality, keymap, platform, signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import { t } from "../lib/i18n";
import { Icon } from "./icon";
import { TooltipContent } from "./tooltip";

export type SessionSuggestionChipProps = {
  sessionId: string | null;
  directory?: string;
  hidden: boolean;
  onApply: (text: string) => void;
  suggestion?: string | null;
  onDismissSuggestion?: (sessionId: string) => void | Promise<void>;
  testID?: string;
};

const touch = platform.idiom === "phone" || platform.idiom === "pad";

type SuggestionActionProps = {
  testID?: string;
  label: string;
  hint: string;
  apply?: boolean;
  onPress: () => void;
  children: JSX.Element;
};

function SuggestionAction(props: SuggestionActionProps) {
  const reason = signal<"hover" | "focus" | "touch" | null>(null);
  let closeTimer: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => clearTimeout(closeTimer));

  const close = () => {
    clearTimeout(closeTimer);
    reason.set(null);
  };
  effect(() => {
    if (reason() !== null) return keymap.bind("escape", close, { when: "always" });
  });

  return (
    <View
      role="button"
      accessible
      accessibilityLabel={props.label}
      testID={props.testID}
      class={`group flex-row h-7 items-center text-muted-foreground hover:bg-transparent hover:text-foreground active:bg-transparent focus-visible:bg-interactive-hover ${props.apply ? "min-w-0 flex-1 shrink justify-start gap-1.5 rounded-[7px]" : "w-7 shrink-0 justify-center rounded-[9px]"} max-[1025px]:pointer-coarse:min-h-9 max-[1025px]:pointer-coarse:min-w-9`}
      onPress={() => {
        close();
        props.onPress();
      }}
      onFocus={() => {
        if (inputModality() === "keyboard") reason.set("focus");
      }}
      onBlur={() => {
        if (reason() === "focus") close();
      }}
      delayLongPress={touch ? 600 : undefined}
      onLongPress={touch ? () => {
        clearTimeout(closeTimer);
        reason.set("touch");
      } : undefined}
      onPressUp={touch ? () => {
        if (reason() === "touch") {
          clearTimeout(closeTimer);
          closeTimer = setTimeout(close, 1600);
        }
      } : undefined}
      tooltip={
        <TooltipContent
          testID={props.testID ? `${props.testID}-tooltip` : undefined}
          side="top"
          sideOffset={props.apply ? 0 : 6}
          class={props.apply ? "max-w-[384px] whitespace-pre-wrap" : undefined}
          open={reason() !== null}
          onOpenChange={(open) => {
            if (reason() === null || reason() === "hover") reason.set(open ? "hover" : null);
          }}
        >
          <Text>{props.hint}</Text>
        </TooltipContent>
      }
    >
      {props.children}
    </View>
  );
}

export function SessionSuggestionChip(props: SessionSuggestionChipProps) {
  const shown = computed(() => Boolean(props.sessionId && props.suggestion && !props.hidden));
  let dismissing = false;
  const dismiss = async () => {
    const { sessionId, onDismissSuggestion } = props;
    if (!sessionId || !onDismissSuggestion || dismissing) return;
    dismissing = true;
    try {
      await onDismissSuggestion(sessionId);
    } catch (error) {
      console.warn("Failed to dismiss suggestion:", error);
    } finally {
      dismissing = false;
    }
  };

  return () => shown() ? (
    <View testID={props.testID} class={`flex-row items-center gap-1 border-b border-oc-edge ps-3 pe-1.5 h-8 max-[1025px]:pointer-coarse:h-10`}>
      <SuggestionAction
        apply
        testID={props.testID ? `${props.testID}-apply` : undefined}
        label={t("chat.suggestion.applyAria")}
        hint={props.suggestion ?? ""}
        onPress={() => {
          if (props.suggestion) props.onApply(props.suggestion);
        }}
      >
        <Icon name="pencil-ai-2" class="size-3.5 opacity-70 transition-opacity group-hover:opacity-100" />
        <Text class="min-w-0 shrink truncate text-[14px] leading-[20px] font-normal">{props.suggestion}</Text>
      </SuggestionAction>
      <SuggestionAction
        testID={props.testID ? `${props.testID}-dismiss` : undefined}
        label={t("chat.suggestion.dismissAria")}
        hint={t("chat.suggestion.dismissAria")}
        onPress={() => void dismiss()}
      >
        <Icon name="close" />
      </SuggestionAction>
    </View>
  ) : null;
}
