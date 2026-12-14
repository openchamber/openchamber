import { Text, View } from "nsh";

import type { LeadChild, TrackState } from "@/components/chat/column/leadTracks";
import type { LeadTrack } from "@/lib/sessionLead";

import { t } from "../lib/i18n";
import { cx } from "./class-names";
import { Icon } from "./icon";
import { SessionActivityDuration } from "./session-activity-duration";
import { SessionActivityIndicator } from "./session-activity-indicator";
import { PendingRequestBadges } from "./session-row-marks";

export type LeadTrackActivity = "running" | "workflow" | "subagent" | "shell" | "image" | "pullRequest" | "extensionWait";

export type LeadTrackRowProps = {
  track: LeadTrack;
  child: LeadChild | undefined;
  now: number;
  onOpen: (child: LeadChild) => void;
  turnActivity?: (sessionId: string) => LeadTrackActivity | null;
  testID?: string;
};

const MINUTE_MS = 60_000;
const ROW = "w-full min-w-0 flex-row items-center gap-2 rounded-md px-2 py-0.5 text-[12.5px] leading-[18px]";

const plain = (text: string) => text.replace(/`/g, "");

function TrackMark(props: { sessionId: string; state: TrackState; activity?: LeadTrackRowProps["turnActivity"] }) {
  const state = props.state;
  switch (state.kind) {
    case "asksYou":
      return <PendingRequestBadges hasPermission={state.permission} hasForm={state.form} />;
    case "working":
      return <SessionActivityIndicator state={props.activity?.(props.sessionId) ?? "running"} />;
    case "waiting":
      return <Icon name="timer" class="size-3 text-muted-foreground" />;
    case "needsLead":
      return <Icon name="lead" class="size-3 text-muted-foreground" />;
    case "failed":
      return <Icon name="error-warning" class="size-3 text-status-error" />;
    case "done":
      return <Icon name="checkbox-circle" class="size-3 text-status-success" />;
  }
}

function waitingText(state: Extract<TrackState, { kind: "waiting" }>, now: number) {
  const elapsed = Math.floor(Math.max(0, now - state.at) / MINUTE_MS);
  const waiting = state.waitingFor ? t("chat.leadDigest.track.waitingFor", { what: state.waitingFor }) : t("chat.leadDigest.track.waiting");
  const time = state.minutes === undefined
    ? t("chat.leadDigest.track.elapsed", { elapsed })
    : t("chat.leadDigest.track.elapsedOf", { elapsed, minutes: Math.round(state.minutes) });
  return `${waiting} · ${time}`;
}

function TrackStateText(props: { sessionId: string; state: TrackState; now: number }) {
  const state = props.state;
  switch (state.kind) {
    case "asksYou":
      return <Text>{t("chat.leadDigest.track.asksYou")}</Text>;
    case "working":
      return (
        <View class="flex-row items-center gap-1.5">
          <Text>{t("chat.leadDigest.track.working")}</Text>
          <SessionActivityDuration sessionId={props.sessionId} running className="text-[12px] leading-[17px]" />
        </View>
      );
    case "waiting":
      return <Text class="truncate">{waitingText(state, props.now)}</Text>;
    case "needsLead":
      return <Text>{t("chat.leadDigest.track.needsLead")}</Text>;
    case "failed":
      return <Text class="text-status-error">{t("chat.leadDigest.track.failed")}</Text>;
    case "done":
      return <Text>{t("chat.leadDigest.track.done")}</Text>;
  }
}

export function LeadTrackRow(props: LeadTrackRowProps) {
  const title = () => plain(props.track.title);
  const line = () => plain(props.track.line);
  const state = () => props.child?.state ?? null;
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);

  const content = () => (
    <>
      <View class="h-5 w-3 shrink-0 items-center justify-center">
        {props.child && state() ? <TrackMark sessionId={props.child.session.id} state={state() ?? { kind: "done" }} activity={props.turnActivity} /> : null}
      </View>
      <Text
        testID={part("text")}
        tooltip={[title(), line()].filter(Boolean).join("\n")}
        class="min-w-0 flex-1 truncate text-start"
      >
        {title() ? <Text class="text-foreground">{title()}</Text> : null}
        {title() && line() ? " " : null}
        {line() ? <Text class={title() ? "text-muted-foreground" : "text-foreground"}>{line()}</Text> : null}
      </Text>
      {props.child && state() ? (
        <View testID={part("state")} class="max-w-[45%] shrink-0 flex-row items-center tabular-nums text-muted-foreground">
          <TrackStateText sessionId={props.child.session.id} state={state() ?? { kind: "done" }} now={props.now} />
        </View>
      ) : null}
    </>
  );

  return (
    <View testID={props.testID}>
      {props.child ? (
        <View
          testID={part("open")}
          role="button"
          accessibilityLabel={[title(), line()].filter(Boolean).join(" ")}
          onPress={() => {
            const child = props.child;
            if (child) props.onOpen(child);
          }}
          class={cx(ROW, "hover:bg-interactive-hover focus-visible:bg-interactive-hover")}
        >
          {content()}
        </View>
      ) : (
        <View class={ROW}>{content()}</View>
      )}
    </View>
  );
}
