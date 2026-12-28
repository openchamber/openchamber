import { cleanup, effect, inputModality, keymap, signal, Text, View } from "nsh";

import type { GitWorktreeArchive } from "@/lib/api/types";

import { currentIntlLocale, t } from "../lib/i18n";
import { dateToLocaleDateString } from "../lib/i18n/intl";
import { Button } from "./button";
import { cx } from "./class-names";
import { Icon } from "./icon";
import { Spinner } from "./spinner";
import { TooltipContent } from "./tooltip";

export type ArchivedWorktreeRowProps = {
  archive: GitWorktreeArchive;
  busy: boolean;
  onRestore: () => void;
  onDelete: () => void;
  touch?: boolean;
  archivedWorktreeLabel?: string;
  sessionDateLabel?: string;
  testID?: string;
};

const TITLE = "min-w-0 truncate text-start text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-medium text-foreground";
const META = "min-w-0 truncate text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground";

function defaultDateLabel(archivedAt: number) {
  const now = new Date();
  const day = new Date(archivedAt).toDateString();
  if (day === now.toDateString()) {
    const minutes = Math.floor((now.getTime() - archivedAt) / 60_000);
    if (minutes < 1) return t("common.relative.justNow");
    if (minutes < 60) return t("common.relative.minutesAgoShort", { count: minutes });
    return t("common.relative.hoursAgoShort", { count: Math.floor(minutes / 60) });
  }
  now.setDate(now.getDate() - 1);
  if (day === now.toDateString()) return t("common.date.yesterday");
  return dateToLocaleDateString(archivedAt, currentIntlLocale(), {
    month: "short", day: "numeric", year: "numeric",
  }).replace(",", "");
}

function DesktopDelete(props: { busy: boolean; label: string; onPress: () => void; testID?: string }) {
  const reason = signal<"hover" | "focus" | "long-press" | null>(null);
  let touchStart: { identifier: number; pageX: number; pageY: number } | undefined;
  let holdTimer: ReturnType<typeof setTimeout> | undefined;
  let closeTimer: ReturnType<typeof setTimeout> | undefined;

  const close = () => {
    clearTimeout(closeTimer);
    reason.set(null);
  };
  const cancelHold = () => {
    touchStart = undefined;
    clearTimeout(holdTimer);
  };
  const endTouch = () => {
    cancelHold();
    if (reason() === "long-press") closeTimer = setTimeout(close, 1600);
  };
  cleanup(() => {
    cancelHold();
    clearTimeout(closeTimer);
  });
  effect(() => {
    if (reason()) return keymap.bind("escape", close, { when: "always", overFocused: true });
  });
  effect(() => {
    if (!props.busy) return;
    cancelHold();
    close();
  });

  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={props.label}
      accessibilityDescription={reason() !== null ? t("sessions.archive.worktree.deleteTooltip") : undefined}
      accessibilityState={{ disabled: props.busy }}
      disabled={props.busy}
      class="flex-row size-6 max-[1025px]:pointer-coarse:size-9 shrink-0 items-center justify-center rounded-md text-muted-foreground opacity-0 transition-opacity hover:text-destructive group-hover:opacity-100 focus-visible:bg-interactive-hover focus-visible:opacity-100 disabled:opacity-50"
      onFocus={() => {
        if (inputModality() === "keyboard") reason.set("focus");
      }}
      onBlur={() => {
        if (reason() === "focus") close();
      }}
      onTouchStart={(event) => {
        if (props.busy || event.pointerType === "mouse") return;
        cancelHold();
        if (reason() === "long-press") close();
        touchStart = event;
        holdTimer = setTimeout(() => {
          clearTimeout(closeTimer);
          reason.set("long-press");
        }, 600);
      }}
      onTouchMove={(event) => {
        if (touchStart?.identifier !== event.identifier) return;
        if (Math.abs(event.pageX - touchStart.pageX) > 10 || Math.abs(event.pageY - touchStart.pageY) > 10) cancelHold();
      }}
      onTouchEnd={endTouch}
      onTouchCancel={endTouch}
      onPress={() => {
        if (reason() === "long-press") return;
        close();
        props.onPress();
      }}
      tooltip={
        <TooltipContent
          testID={props.testID ? `${props.testID}-tooltip` : undefined}
          side="top"
          sideOffset={4}
          disabled={props.busy}
          open={reason() !== null}
          onOpenChange={(open) => {
            if (reason() === null || reason() === "hover") reason.set(open ? "hover" : null);
          }}
        >
          <Text>{t("sessions.archive.worktree.deleteTooltip")}</Text>
        </TooltipContent>
      }
    >
      <Icon name="delete-bin" class="size-3.5" />
    </View>
  );
}

export function ArchivedWorktreeRow(props: ArchivedWorktreeRowProps) {
  const partID = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const label = () => props.archivedWorktreeLabel ??
    (props.archive.title || props.archive.branch || props.archive.path.split("/").filter(Boolean).pop() || props.archive.path);
  const date = () => props.sessionDateLabel ?? defaultDateLabel(props.archive.archivedAt);
  const showBranch = () => Boolean(props.archive.branch) && props.archive.branch !== label();
  const metadata = (className: string) => (
    <Text testID={partID("meta")} class={cx(META, showBranch() && "leading-[18px] max-[1025px]:pointer-coarse:leading-[23px]", className)}>
      {showBranch() ? <Text class="font-mono">{props.archive.branch}</Text> : null}
      {showBranch() ? " · " : null}{date()}
    </Text>
  );
  const restore = (touch: boolean) => (
    <Button
      testID={partID("restore")}
      size={touch ? "sm" : "xs"}
      variant="outline"
      class={touch ? "px-2 focus-visible:bg-btn-outline-bg-hover" : "ms-auto px-1.5 focus-visible:bg-btn-outline-bg-hover"}
      disabled={props.busy}
      onPress={props.onRestore}
      accessibilityLabel={t("sessions.archive.worktree.restoreAria", { label: label() })}
    >
      {props.busy
        ? <Spinner testID={partID("spinner")} class="size-3" />
        : <Icon name="inbox-unarchive" class={touch ? "size-4" : "size-3.5"} />}
      <Text>{t("sessions.archive.worktree.restore")}</Text>
    </Button>
  );
  const deleteLabel = () => t("sessions.archive.worktree.deleteAria", { label: label() });

  return () => props.touch ? (
    <View testID={props.testID} class="min-w-0 flex-row items-center gap-2 py-1 ps-3 pe-1">
      <Icon name="worktree" class="size-3.5 self-start mt-[0.1875rem] text-muted-foreground" />
      <View class="min-w-0 flex-1">
        <Text testID={partID("label")} class={TITLE} style={{ writingDirection: "auto" }}>{label()}</Text>
        {metadata("")}
      </View>
      {restore(true)}
      <Button
        testID={partID("delete")}
        size="lg"
        variant="ghost"
        class="w-10 rounded-lg px-0 text-muted-foreground hover:text-foreground focus-visible:bg-btn-ghost-bg-hover"
        disabled={props.busy}
        onPress={props.onDelete}
        accessibilityLabel={deleteLabel()}
      >
        <Icon name="delete-bin" class="size-5" />
      </Button>
    </View>
  ) : (
    <View testID={props.testID} class="group min-w-0 flex-row items-center gap-2 py-1 ps-2 pe-1">
      <Icon name="worktree" class="size-3.5 text-muted-foreground" />
      <Text
        testID={partID("label")}
        class={`${TITLE} shrink`}
        style={{ writingDirection: "auto" }}
        tooltip={props.archive.path ? (
          <TooltipContent delay={500}>
            <Text style={{ writingDirection: "ltr" }}>{props.archive.path}</Text>
          </TooltipContent>
        ) : undefined}
      >
        {label()}
      </Text>
      {metadata("shrink")}
      {restore(false)}
      <DesktopDelete testID={partID("delete")} busy={props.busy} label={deleteLabel()} onPress={props.onDelete} />
    </View>
  );
}
