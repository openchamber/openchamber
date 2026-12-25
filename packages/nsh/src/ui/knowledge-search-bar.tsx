import { cleanup, effect, inputModality, keymap, signal, Text, untracked, View } from "nsh";
import type { GestureResponderEvent, InputRef } from "nsh";
import { Input } from "nsh/base";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { takesPointerClass } from "./dropdown-menu/menu-held-area";
import { SurfaceEdges } from "./elevation";
import { Icon } from "./icon";
import { TooltipContent } from "./tooltip";

export type KnowledgeSearchBarProps = {
  query: string;
  onQueryChange: (query: string) => void;
  placeholder: string;
  nothingFound: boolean;
  focusRequest: number;
  onClose: () => void;
  testID?: string;
};

function CloseControl(props: Pick<KnowledgeSearchBarProps, "onClose" | "testID">) {
  const reason = signal<"hover" | "keyboard" | "hold" | null>(null);
  let contact: { id: number; x: number; y: number } | undefined;
  let holdTimer: ReturnType<typeof setTimeout> | undefined;
  let dismissTimer: ReturnType<typeof setTimeout> | undefined;

  const cancelHold = () => {
    contact = undefined;
    clearTimeout(holdTimer);
  };
  const finishHold = (event: GestureResponderEvent) => {
    if (contact?.id !== event.identifier) return;
    cancelHold();
    if (reason() === "hold") dismissTimer = setTimeout(() => reason.set(null), 1600);
  };

  cleanup(() => {
    cancelHold();
    clearTimeout(dismissTimer);
  });

  effect(() => {
    if (reason() === "keyboard") {
      return keymap.bind("escape", () => reason.set(null), { forFocus: true });
    }
  });

  return (
    <View
      class="shrink-0"
      tooltip={
        <TooltipContent
          testID={props.testID ? `${props.testID}-tooltip` : undefined}
          side="bottom"
          sideOffset={6}
          open={reason() !== null}
          onOpenChange={(open) => {
            if (reason() === null || reason() === "hover") reason.set(open ? "hover" : null);
          }}
        >
          <Text>{t("chat.search.close")}</Text>
        </TooltipContent>
      }
      onFocusIn={() => {
        if (inputModality() === "keyboard") reason.set("keyboard");
      }}
      onFocusOut={() => {
        if (reason() === "keyboard") reason.set(null);
      }}
      onTouchStartCapture={(event) => {
        if (event.pointerType !== "touch" && event.pointerType !== "pen") return;
        cancelHold();
        clearTimeout(dismissTimer);
        if (reason() === "hold") reason.set(null);
        contact = { id: event.identifier, x: event.pageX, y: event.pageY };
        holdTimer = setTimeout(() => reason.set("hold"), 600);
      }}
      onTouchMoveCapture={(event) => {
        if (contact?.id !== event.identifier || reason() === "hold") return;
        if (Math.abs(event.pageX - contact.x) > 10 || Math.abs(event.pageY - contact.y) > 10) cancelHold();
      }}
      onTouchEndCapture={finishHold}
      onTouchCancelCapture={finishHold}
    >
      <Button
        testID={props.testID ? `${props.testID}-close` : undefined}
        variant="ghost"
        size="icon"
        class="h-6 w-6 focus-visible:bg-interactive-hover"
        onPress={() => {
          if (reason() === "hold" && inputModality() === "pointer") return;
          reason.set(null);
          props.onClose();
        }}
        accessibilityLabel={t("chat.search.close")}
      >
        <View accessibilityElementsHidden>
          <Icon name="close" testID={props.testID ? `${props.testID}-close-icon` : undefined} />
        </View>
      </Button>
    </View>
  );
}

export function KnowledgeSearchBar(props: KnowledgeSearchBarProps) {
  let input: InputRef | undefined;
  const focused = signal(false);
  const composing = signal(false);
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;

  effect(() => {
    void props.focusRequest;
    input?.focus();
    input?.setSelection(0, untracked(() => props.query.length));
  });

  effect(() => {
    if (focused() && !composing()) {
      return keymap.bind("escape", () => props.onClose(), { when: "always", forFocus: true, overFocused: true });
    }
  });

  return (
    <View
      testID={props.testID}
      role="search"
      class={`${takesPointerClass()} relative flex-row shrink items-center gap-1 rounded-[9px] border border-border bg-surface-elevated py-1 ps-2.5 pe-1 antialiased shadow-[0_1px_2px_-0.5px_rgba(0,0,0,0.06),0_4px_10px_-2px_rgba(0,0,0,0.07)] dark:shadow-[0_2px_4px_0_rgba(0,0,0,0.25),0_1px_2px_0_rgba(0,0,0,0.25)]`}
    >
      <SurfaceEdges radius={9} />
      <View accessibilityElementsHidden class="shrink-0">
        <Icon name="search" testID={id("icon")} class="size-3.5 text-muted-foreground" />
      </View>
      <Input
        ref={(node) => { input = node; }}
        testID={id("input")}
        role="textbox"
        value={props.query}
        placeholder={props.placeholder}
        accessibilityLabel={props.placeholder}
        submitBehavior="submit"
        class="h-7 w-48 min-w-0 shrink bg-transparent p-0 text-[12.5px] leading-[18px] text-foreground placeholder:text-muted-foreground"
        onChange={({ value }) => props.onQueryChange(value)}
        onFocus={() => focused.set(true)}
        onBlur={() => {
          focused.set(false);
          composing.set(false);
        }}
        onCompositionChange={({ composing: active }) => composing.set(active)}
      />
      {props.nothingFound ? (
        <Text
          testID={id("status")}
          class="shrink-0 whitespace-nowrap text-[12px] leading-[17px] text-muted-foreground"
          accessibilityLiveRegion="polite"
        >
          {t("chat.search.noResults")}
        </Text>
      ) : null}
      <CloseControl testID={props.testID} onClose={props.onClose} />
    </View>
  );
}
