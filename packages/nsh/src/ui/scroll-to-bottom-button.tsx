import { computed, signal, Text, View, windowSize } from "nsh";
import type { JSX } from "nsh";

import { BackgroundWorkButton } from "./background-work-button";
import { cx } from "./class-names";
import { takesPointerClass } from "./dropdown-menu/menu-held-area";
import { Icon } from "./icon";
import { comingChatWidth } from "./motion/chat-width";
import { rem } from "./root-size";
import { Tooltip } from "./tooltip";
import { TooltipPressable } from "./tooltip-hold";
import { t } from "../lib/i18n";
import { inputColumnWidth } from "./chat-column-width";

export type ScrollToBottomButtonProps = {
  visible: boolean;
  working?: boolean;
  onClick: () => void;
  workingLabel?: string | null;
  canBackground?: boolean;
  onBackgroundWork?: () => void;
  floatingPanelClearance?: number;
  testID?: string;
};

const ACTION_HEIGHT = "h-[1.625rem] max-[1025px]:pointer-coarse:min-h-9 max-[1025px]:pointer-coarse:min-w-9";

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

function ScrollAction(props: { onClick: () => void; testID?: string; children?: JSX.Element }) {
  return (
    <Tooltip triggerClass="min-w-0 max-w-full flex-1 flex-row" side="top" sideOffset={6} content={<Text>{t("chat.scrollToBottom.aria")}</Text>}>
      <TooltipPressable
        testID={props.testID}
        role="button"
        onPress={props.onClick}
        accessibilityLabel={t("chat.scrollToBottom.aria")}
        class={`${ACTION_HEIGHT} min-w-0 max-w-full flex-1 flex-row items-center rounded-full`}
      >
        <View class="h-full w-7 shrink-0 grow basis-7 items-center justify-center text-muted-foreground">
          <Icon name="arrow-down" class="h-4 w-4" />
        </View>
        {props.children}
      </TooltipPressable>
    </Tooltip>
  );
}

function WorkingPillBody(props: { onClick: () => void; label: string | null; canBackground: boolean; onBackgroundWork?: () => void; testID?: string }) {
  const labelled = computed(() => Boolean(props.label));
  const canBackground = computed(() => props.canBackground);
  return () => {
    if (!labelled()) return <ScrollAction testID={part(props.testID, "bottom")} onClick={props.onClick} />;
    return (
      <>
        <ScrollAction testID={part(props.testID, "bottom")} onClick={props.onClick}>
          <Text
            testID={part(props.testID, "label")}
            class={cx("-ms-px min-w-0 truncate text-[13px] leading-5 text-muted-foreground", props.canBackground ? "pe-1" : "pe-2")}
          >
            {props.label}
          </Text>
        </ScrollAction>
        {canBackground() ? (
          <BackgroundWorkButton onClick={() => props.onBackgroundWork?.()} className="me-0.5 h-6 w-6" />
        ) : null}
      </>
    );
  };
}

export default function ScrollToBottomButton(props: ScrollToBottomButtonProps) {
  const pill = computed(() => props.working === true && props.visible);
  const parentWidth = signal(0);
  const columnPadding = () => {
    const viewport = windowSize().width;
    return viewport >= 1024
      ? Math.max(rem(1), Math.min(rem(1.5), comingChatWidth(parentWidth()) * 0.03))
      : Math.max(rem(0.75), Math.min(rem(1), viewport * 0.025));
  };
  return (
    <View
      testID={props.testID}
      onLayout={({ bounds }) => parentWidth.set(bounds.size.width)}
      class={cx(
        "pointer-events-none absolute inset-x-0 bottom-full mb-2 transition-opacity duration-100",
        props.visible ? "opacity-100" : "opacity-0",
      )}
      style={{ transform: [{ translateY: -(props.floatingPanelClearance ?? 0) }] }}
    >
      <View class="w-full self-center" style={{ maxWidth: inputColumnWidth(), paddingHorizontal: columnPadding() }}>
        <View class="max-w-full flex-row self-start rounded-full shadow-[0_2px_6px_-2px_rgb(0_0_0_/_0.10)] dark:shadow-[0_2px_6px_-2px_rgb(0_0_0_/_0.35)]">
          <View
            testID={part(props.testID, "pill")}
            class={cx(
              "min-h-7 max-w-full flex-row items-center rounded-full border border-black/[0.06] bg-oc-surface-floating text-surface-elevated-foreground dark:border-white/[0.08]",
              props.visible ? takesPointerClass() : "pointer-events-none",
            )}
          >
            {pill() ? (
              <WorkingPillBody
                testID={props.testID}
                onClick={props.onClick}
                label={props.workingLabel ?? null}
                canBackground={props.canBackground === true}
                onBackgroundWork={props.onBackgroundWork}
              />
            ) : (
              <ScrollAction testID={part(props.testID, "bottom")} onClick={props.onClick} />
            )}
          </View>
        </View>
      </View>
    </View>
  );
}
