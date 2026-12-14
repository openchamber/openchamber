import { cleanup, computed, effect, Image, inputModality, keymap, platform, signal, Text, View } from "nsh";

import type { Session, SessionStatus } from "@/lib/opencode/model";
import { isReviewSuggested } from "@/lib/sessionWorkMetadata";
import type { WalkthroughTarget } from "@/lib/walkthrough/types";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { FOCUS_FILL } from "./focus";
import { icons } from "./icons";
import { TooltipContent } from "./tooltip";

export type SessionReviewHintRowProps = {
  sessionId: string | null;
  directory?: string;
  onAIReview: () => void;
  session?: Session;
  status?: SessionStatus;
  requestWalkthroughTarget?: (directory: string, target: WalkthroughTarget) => void;
  testID?: string;
};

const touch = platform.idiom === "phone" || platform.idiom === "pad";

function ReviewAction(props: {
  label: string;
  description: string;
  onPress: () => void;
  testID?: string;
}) {
  const open = signal<boolean | undefined>(undefined);
  const visible = signal(false);
  let closeTimer: ReturnType<typeof setTimeout> | undefined;

  const close = () => {
    clearTimeout(closeTimer);
    open.set(false);
  };
  cleanup(() => clearTimeout(closeTimer));
  effect(() => {
    if (open() ?? visible()) return keymap.bind("escape", close, { when: "always", overFocused: true });
  });

  return (
    <View
      class="shrink-0"
      focusable={false}
      onMouseEnter={() => {
        if (open() === false) open.set(undefined);
      }}
      onFocusIn={() => {
        if (inputModality() === "keyboard") open.set(true);
      }}
      onFocusOut={close}
      delayLongPress={touch ? 600 : undefined}
      onLongPress={touch ? () => {
        clearTimeout(closeTimer);
        open.set(true);
        closeTimer = setTimeout(close, 1600);
      } : undefined}
      tooltip={
        <TooltipContent
          testID={props.testID ? `${props.testID}-tooltip` : undefined}
          side="top"
          sideOffset={6}
          delay={0}
          open={open()}
          onOpenChange={visible.set}
        >
          <Text>{props.description}</Text>
        </TooltipContent>
      }
    >
      <Button
        testID={props.testID}
        variant="ghost"
        size="sm"
        class={`shrink-0 text-foreground/80 hover:bg-transparent hover:text-foreground ${FOCUS_FILL}`}
        label={props.label}
        onPress={() => {
          close();
          props.onPress();
        }}
      />
    </View>
  );
}

export function SessionReviewHintRow(props: SessionReviewHintRowProps) {
  const shown = computed(() => {
    const { sessionId, directory, session, status } = props;
    return Boolean(
      sessionId && directory
      && useUIStore((state) => state.sessionReviewOfferEnabled)
      && (!status || status.type === "idle")
      && isReviewSuggested(session, useUIStore((state) => state.sessionDoneHintEnabled)),
    );
  });
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;

  const handleWalkthrough = () => {
    const directory = props.directory;
    if (!directory) return;
    props.requestWalkthroughTarget?.(directory, { source: { kind: "working-tree", scope: "all" } });
    useUIStore.getState().openContextSurface(directory, "walkthrough");
  };

  return () => shown() ? (
    <View testID={props.testID} class="h-8 flex-row items-center gap-2 border-b border-oc-edge ps-3 pe-1.5">
      <Image
        testID={id("icon")}
        src={icons["file-edit"]}
        accessibilityElementsHidden
        class="tint-current size-3.5 shrink-0 text-muted-foreground"
      />
      <Text testID={id("text")} class="min-w-0 flex-1 truncate text-sm text-start text-muted-foreground">
        {t("chat.work.reviewHint.text")}
      </Text>
      <ReviewAction
        testID={id("ai-review")}
        label={t("chat.work.reviewHint.aiReview")}
        description={t("contextTooltips.chat.aiReview")}
        onPress={() => props.onAIReview()}
      />
      <ReviewAction
        testID={id("walkthrough")}
        label={t("walkthrough.action.open")}
        description={t("contextTooltips.chat.walkthrough")}
        onPress={handleWalkthrough}
      />
    </View>
  ) : null;
}
