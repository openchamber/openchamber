import { cleanup, computed, effect, Image, inputModality, keymap, platform, signal, Text, View } from "nsh";

import { t } from "../lib/i18n";
import { icons } from "./icons";
import { TooltipContent } from "./tooltip";

export type AIHighlightsBoxProps = {
  highlights: string[];
  onInsert: (highlights: string[]) => void;
  testID?: string;
};

const TOUCH = platform.idiom === "phone" || platform.idiom === "pad";

function collapseTextWhitespace(text: string): string {
  return text.replace(/[ \t\r\n\f]+/g, " ").replace(/^ | $/g, "");
}

function InsertHighlights(props: { onPress: () => void; testID?: string }) {
  const reason = signal<"native" | "focus" | "touch" | null>(null);
  let closeTimer: ReturnType<typeof setTimeout> | undefined;
  let longPressed = false;
  const close = () => {
    clearTimeout(closeTimer);
    reason.set(null);
  };
  cleanup(() => clearTimeout(closeTimer));
  effect(() => {
    if (reason()) return keymap.bind("escape", close, { when: "always" });
  });

  const description = () => collapseTextWhitespace(t("gitView.commit.aiHighlights.insertTooltip"));

  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={t("gitView.commit.aiHighlights.insertAria")}
      accessibilityDescription={reason() ? description() : undefined}
      class="size-6 shrink-0 items-center justify-center rounded-[7px] text-foreground hover:bg-interactive-hover focus-visible:bg-interactive-hover"
      onPress={({ clickCount }) => {
        if (longPressed && clickCount !== 0) {
          longPressed = false;
          return;
        }
        close();
        props.onPress();
      }}
      onFocus={() => {
        if (inputModality() === "keyboard") reason.set("focus");
      }}
      onBlur={() => {
        if (reason() === "focus") close();
      }}
      delayLongPress={TOUCH ? 600 : undefined}
      onPressDown={TOUCH ? () => {
        longPressed = false;
        close();
      } : undefined}
      onLongPress={TOUCH ? () => {
        longPressed = true;
        reason.set("touch");
      } : undefined}
      onPressUp={TOUCH ? () => {
        if (reason() === "touch") {
          closeTimer = setTimeout(() => {
            longPressed = false;
            close();
          }, 1600);
        }
      } : undefined}
      tooltip={
        <TooltipContent
          testID={props.testID ? `${props.testID}-tooltip` : undefined}
          sideOffset={8}
          delay={600}
          open={reason() !== null}
          onOpenChange={(open) => {
            if (reason() === null || reason() === "native") reason.set(open ? "native" : null);
          }}
        >
          <Text>{description()}</Text>
        </TooltipContent>
      }
    >
      <Image src={icons["arrow-down"]} accessibilityElementsHidden class="size-4 shrink-0 tint-current" />
    </View>
  );
}

export function AIHighlightsBox(props: AIHighlightsBoxProps) {
  const hasHighlights = computed(() => props.highlights.length > 0);
  return () => hasHighlights() ? (
    <View testID={props.testID} class="gap-2 rounded-xl bg-oc-tile px-3 py-2">
      <View class="flex-row items-center justify-between gap-2">
        <Text class="shrink text-[12px] leading-[17px] text-muted-foreground text-start">
          {t("gitView.commit.aiHighlights.title")}
        </Text>
        <InsertHighlights
          testID={props.testID ? `${props.testID}-insert` : undefined}
          onPress={() => props.onInsert(props.highlights)}
        />
      </View>
      <View role="list" class="gap-1">
        {props.highlights.map((highlight, index) => (
          <Text
            testID={props.testID ? `${props.testID}-highlight-${index}` : undefined}
            class="text-[12.5px] leading-[18px] text-foreground text-start"
          >
            {collapseTextWhitespace(highlight)}
          </Text>
        ))}
      </View>
    </View>
  ) : null;
}
