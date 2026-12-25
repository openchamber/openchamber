import { effect, inputModality, keymap, signal, Text, View, windowSize } from "nsh";
import type { JSX } from "nsh";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { FOCUS_FILL } from "./focus";
import { rem } from "./root-size";
import { StopIcon } from "./stop-icon";
import { Tooltip } from "./tooltip";
import { inputColumnWidth } from "./chat-column-width";

export type ReadOnlyPromptBannerProps = {
  text: string;
  onStop?: () => void;
  stopLabel?: string;
  leading?: JSX.Element;
  action?: JSX.Element;
  topRows?: JSX.Element;
  offline?: boolean;
  chatWidth?: "standard" | "wider";
  paddingScale?: number;
  testID?: string;
};

function StopButton(props: Pick<ReadOnlyPromptBannerProps, "offline" | "onStop" | "stopLabel" | "testID">) {
  const override = signal<boolean | undefined>(undefined);
  const hoveredHint = signal(false);
  const dismiss = () => {
    override.set(false);
    hoveredHint.set(false);
  };
  const releaseDismissal = () => {
    if (override() === false) override.set(undefined);
  };
  effect(() => {
    if (props.offline) {
      override.set(undefined);
      hoveredHint.set(false);
    } else if (override() ?? hoveredHint()) {
      return keymap.bind("escape", dismiss, { when: "always" });
    }
  });

  return (
    <View
      class="-my-1.5 -me-2 shrink-0"
      onFocusIn={() => {
        if (!props.offline && inputModality() === "keyboard") override.set(true);
      }}
      onFocusOut={() => override.set(undefined)}
      onMouseEnter={releaseDismissal}
      onMouseLeave={releaseDismissal}
    >
      <Tooltip
        testID={props.testID ? `${props.testID}-tooltip` : undefined}
        side="top"
        sideOffset={6}
        delay={0}
        disabled={props.offline}
        open={override()}
        onOpenChange={hoveredHint.set}
        content={props.stopLabel ? <Text>{props.stopLabel}</Text> : null}
      >
        <Button
          testID={props.testID ? `${props.testID}-stop` : undefined}
          variant="ghost"
          size="icon"
          class={`text-status-error hover:text-status-error ${FOCUS_FILL}`}
          accessibilityLabel={props.stopLabel}
          disabled={props.offline}
          onPress={() => {
            if (props.offline) return;
            dismiss();
            props.onStop?.();
          }}
        >
          <StopIcon class="size-4 text-status-error" />
        </Button>
      </Tooltip>
    </View>
  );
}

export function ReadOnlyPromptBanner(props: ReadOnlyPromptBannerProps) {
  const width = signal(0);
  const spacing = (pixels: number) => pixels * (props.paddingScale ?? 1);
  const columnPadding = () => {
    const viewport = windowSize().width;
    const inset = viewport >= 1024
      ? Math.min(rem(1.5), Math.max(rem(1), width() * 0.03))
      : Math.min(rem(1), Math.max(rem(0.75), viewport * 0.025));
    return spacing(inset);
  };
  const partID = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;

  return (
    <View class="w-full items-center" style={{ paddingVertical: spacing(12) }} onLayout={({ bounds }) => width.set(bounds.size.width)}>
      <View class="w-full" style={{ maxWidth: inputColumnWidth(props.chatWidth === "standard" ? "default" : props.chatWidth), paddingHorizontal: columnPadding() }}>
        <View testID={props.testID} class="overflow-hidden rounded-2xl border border-oc-edge bg-surface-background">
          {props.topRows}
          <View
            class="flex-row items-center text-[13.5px] leading-[20px] text-muted-foreground antialiased"
            style={{ gap: spacing(8), paddingHorizontal: spacing(16), paddingVertical: spacing(12) }}
          >
            {props.leading ? (
              <View testID={partID("leading")} class="min-w-0 shrink-0 flex-row items-center" style={{ gap: spacing(6) }}>
                {props.leading}
              </View>
            ) : null}
            <View testID={partID("message")} class="min-w-0 flex-1">
              {props.text ? <Text class="text-center">{props.text}</Text> : null}
            </View>
            {props.action}
            {props.onStop ? (
              <>
                {props.offline ? (
                  <Text testID={partID("reconnect")} class="text-[12.5px] leading-[18px]">
                    {t("connection.unavailable.reconnectToStop")}
                  </Text>
                ) : null}
                <StopButton testID={props.testID} offline={props.offline} stopLabel={props.stopLabel} onStop={props.onStop} />
              </>
            ) : null}
          </View>
        </View>
      </View>
    </View>
  );
}
