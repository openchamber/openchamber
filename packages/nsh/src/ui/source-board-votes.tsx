import { cleanup, computed, effect, inputModality, keymap, signal, Text, View } from "nsh";

import { REFERENCE_META_TEXT } from "@/components/references/referencePickerItems";
import { formatVoteValue } from "@/lib/source-control/reviewLabels";
import type { ChangeRequestVoteLabel } from "@/lib/source-control/types";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { rowTooltip } from "./row-tooltip";
import { TooltipContent } from "./tooltip";

export type SourceBoardVotesProps = {
  labels: ChangeRequestVoteLabel[];
  votes: Record<string, number>;
  onChange: (votes: Record<string, number>) => void;
  disabled: boolean;
  testID?: string;
};

const META = "truncate text-[12.5px] leading-[18px]";
type HintOwner = (close: () => void) => () => void;

function VoteButton(props: {
  testID?: string;
  name: string;
  value: number;
  description?: string;
  disabled: boolean;
  selected: boolean;
  onPick: () => void;
  claimHint: HintOwner;
}) {
  const open = signal<"hover" | "focus" | "touch" | null>(null);
  const value = () => formatVoteValue(props.value);
  const label = () => t("sourceBoard.vote.valueAria", { label: props.name, value: value() });
  let touchStart: { x: number; y: number } | undefined;
  let holdTimer: ReturnType<typeof setTimeout> | undefined;
  let closeTimer: ReturnType<typeof setTimeout> | undefined;
  let releaseHint: (() => void) | undefined;

  const stopHold = () => {
    clearTimeout(holdTimer);
    touchStart = undefined;
  };
  const close = () => {
    clearTimeout(closeTimer);
    stopHold();
    releaseHint?.();
    releaseHint = undefined;
    open.set(null);
  };
  const show = (reason: "hover" | "focus" | "touch") => {
    releaseHint ??= props.claimHint(close);
    open.set(reason);
  };
  cleanup(() => {
    clearTimeout(holdTimer);
    clearTimeout(closeTimer);
    releaseHint?.();
  });
  effect(() => {
    if (open() === null) return;
    const unbind = keymap.bind("escape", close);
    cleanup(unbind);
  });

  return (
    <View
      testID={props.testID ? `${props.testID}-trigger` : undefined}
      class="flex-row shrink-0"
      onFocusIn={() => {
        if (!props.disabled && inputModality() !== "pointer") show("focus");
      }}
      onFocusOut={() => {
        if (open() === "focus") close();
      }}
      onTouchStartCapture={({ pageX, pageY, pointerType }) => {
        if (pointerType === "mouse") return;
        close();
        touchStart = { x: pageX, y: pageY };
        holdTimer = setTimeout(() => show("touch"), 600);
      }}
      onTouchMoveCapture={({ pageX, pageY }) => {
        if (touchStart && (Math.abs(pageX - touchStart.x) > 10 || Math.abs(pageY - touchStart.y) > 10)) stopHold();
      }}
      onTouchEndCapture={() => {
        stopHold();
        if (open() === "touch") closeTimer = setTimeout(close, 1600);
      }}
      onTouchCancelCapture={({ pointerType }) => {
        if (pointerType !== "mouse") close();
      }}
      tooltip={
        <TooltipContent
          testID={props.testID ? `${props.testID}-tooltip` : undefined}
          sideOffset={6}
          open={open() !== null}
          onOpenChange={(shown) => {
            if (open() !== null && open() !== "hover") return;
            if (shown) show("hover");
            else close();
          }}
        >
          <Text>{props.description || label()}</Text>
        </TooltipContent>
      }
    >
      <Button
        testID={props.testID}
        variant="chip"
        size="xs"
        class={props.selected ? "tabular-nums hover:bg-interactive-selection hover:text-interactive-selection-foreground" : "tabular-nums"}
        pressed={props.selected}
        accessibilityLabel={label()}
        disabled={props.disabled}
        onPress={() => {
          if (props.disabled || open() === "touch") return;
          close();
          props.onPick();
        }}
      >
        <Text style={{ fontVariant: ["tabular-nums"] }}>{value()}</Text>
      </Button>
    </View>
  );
}

function VoteRow(props: {
  label: ChangeRequestVoteLabel;
  selected?: number;
  disabled: boolean;
  onPick: (value: number) => void;
  claimHint: HintOwner;
  testID?: string;
}) {
  const descriptions = computed(() => new Map(props.label.values.map(({ value, description }) => [value, description])));
  const permitted = computed(() => [...props.label.permitted].sort((a, b) => a - b));
  const cast = computed(() => props.label.votes.filter(({ value }) => value !== 0));
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;

  return (
    <View testID={props.testID} class="min-w-0 flex-row flex-wrap items-center gap-x-2 gap-y-1">
      <Text testID={id("name")} class={`w-28 shrink-0 ${META} text-foreground`} tooltip={rowTooltip(props.label.name)}>
        {props.label.name}
      </Text>
      <View class="min-w-0 max-w-full flex-row flex-wrap items-center gap-1">
        {permitted().map((value) => (
          <VoteButton
            testID={id(`vote-${value}`)}
            name={props.label.name}
            value={value}
            description={descriptions().get(value)}
            disabled={props.disabled}
            selected={props.selected === value}
            onPick={() => props.onPick(value)}
            claimHint={props.claimHint}
          />
        ))}
      </View>
      {cast().length > 0 ? (
        <Text testID={id("history")} class={`min-w-0 max-w-full ${META} ${REFERENCE_META_TEXT}`}>
          {cast().map(({ user, value }) => t("sourceBoard.vote.byUser", { user: user.username, value: formatVoteValue(value) })).join(", ")}
        </Text>
      ) : null}
    </View>
  );
}

export function SourceBoardVotes(props: SourceBoardVotesProps) {
  const votable = computed(() => props.labels.filter(({ permitted }) => permitted.length > 0));
  let activeHint: (() => void) | undefined;
  const claimHint: HintOwner = (close) => {
    activeHint?.();
    activeHint = close;
    return () => {
      if (activeHint === close) activeHint = undefined;
    };
  };
  const pick = (label: string, value: number) => {
    const next = { ...props.votes };
    if (next[label] === value) delete next[label];
    else next[label] = value;
    props.onChange(next);
  };

  return () => votable().length > 0 ? (
    <View testID={props.testID} class="flex-col gap-1.5" role="group" accessibilityLabel={t("sourceBoard.vote.label")}>
      {votable().map((label, index) => (
        <VoteRow
          testID={props.testID ? `${props.testID}-row-${index}` : undefined}
          label={label}
          disabled={props.disabled}
          selected={props.votes[label.name]}
          onPick={(value) => pick(label.name, value)}
          claimHint={claimHint}
        />
      ))}
    </View>
  ) : null;
}
