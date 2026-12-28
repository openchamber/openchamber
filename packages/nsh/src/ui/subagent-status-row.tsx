import { Text, View } from "nsh";

import { formatSessionActivityDuration } from "@/components/session/sessionActivityDurationFormat";
import { formatCost } from "@/components/chat/work-status/subagentCost";
import type { subagentRowLook as reactSubagentRowLook, SubagentRow } from "@/components/chat/work-status/useSubagentRows";
import { hasRightToLeftText } from "@/lib/i18n/textDirection";

import { t, translate } from "../lib/i18n";
import { Icon } from "./icon";
import { icons } from "./icons";
import { SessionActivityDuration } from "./session-activity-duration";
import { SubagentActivityText, SubagentContextValue } from "./subagent-live";
import type { SubagentActivityTextProps, SubagentContextValueProps } from "./subagent-live";
import { WorkStatusRow, WorkStatusValue } from "./work-status-primitives";
import { WorkStatusTouch } from "./work-status-touch";

export type SubagentRowLook = ReturnType<typeof reactSubagentRowLook>;

export type SubagentStatusRowProps = {
  row: SubagentRow;
  directory: string | null;
  onClick?: () => void;
  ariaLabel: string;
  expanded?: boolean;
  showActivity?: boolean;
  subagentRowLook?: SubagentRowLook;
  subagentElapsedMs?: number;
  activityStartedAt?: number;
  sessionReadDirectory?: string | null;
  formattedTelemetryTokens?: string;
  activity?: SubagentActivityTextProps["activity"];
  context?: Partial<Pick<SubagentContextValueProps, "messages" | "providers" | "usageTone">>;
  testID?: string;
};

const RESTING_LOOK: SubagentRowLook = { icon: "time", color: undefined, labelKey: null };

const sub = (testID: string | undefined, part: string) => (testID ? `${testID}-${part}` : undefined);
const isIconName = (name: string): name is keyof typeof icons => Object.hasOwn(icons, name);

const lookColor = (color: string | undefined): string | undefined => {
  switch (color) {
    case "var(--status-warning)": return "text-status-warning";
    case "var(--status-info)": return "text-status-info";
    case "var(--status-error)": return "text-status-error";
    case "var(--status-success)": return "text-status-success";
    default: return undefined;
  }
};

function LookIcon(props: { look: SubagentRowLook; testID?: string }) {
  const touch = WorkStatusTouch();
  return () => {
    const name = props.look.icon;
    return isIconName(name) ? (
      <Icon
        name={name}
        class={`${touch ? "size-4" : "size-3"} ${lookColor(props.look.color) ?? ""}`}
        testID={sub(props.testID, `icon-${name}`)}
      />
    ) : null;
  };
}

function SubagentIdentity(props: { row: SubagentRow; testID?: string }) {
  const direction = () => {
    const firstLetter = `${props.row.agent ?? ""}${props.row.modelName ?? ""}${props.row.modelName ? props.row.effort ?? "" : ""}`.match(/\p{L}/u)?.[0];
    return firstLetter ? hasRightToLeftText(firstLetter) ? "rtl" : "ltr" : undefined;
  };
  return (
    <View class="min-w-0 flex-1 flex-row items-baseline whitespace-nowrap" style={{ direction: direction() }}>
      {props.row.agent ? <Text testID={sub(props.testID, "agent")} class="max-w-full shrink-0 truncate" style={{ writingDirection: direction() }}>{props.row.agent}</Text> : null}
      {props.row.modelName ? (
        <Text testID={sub(props.testID, "model")} class="min-w-0 shrink truncate" style={{ writingDirection: direction() }}>
          {props.row.agent ? <Text class="whitespace-pre">{" · "}</Text> : null}
          {props.row.modelName}
          {props.row.effort ? <Text class="whitespace-pre opacity-60">{` / ${props.row.effort}`}</Text> : null}
        </Text>
      ) : null}
    </View>
  );
}

function RowDetail(props: Pick<SubagentStatusRowProps, "row" | "directory" | "showActivity" | "subagentElapsedMs" | "sessionReadDirectory" | "activity" | "testID">) {
  const row = () => props.row;
  return () => row().busy && !row().waitingOnBackground && !row().blocked && !row().asked ? (
    <View testID={sub(props.testID, "activity")} class="min-w-0 truncate">
      <SubagentActivityText
        childId={row().child.id}
        directory={(props.sessionReadDirectory === undefined ? row().child.directory : props.sessionReadDirectory) || props.directory}
        identity={row().identity}
        quiet={<SubagentIdentity row={row()} testID={props.testID} />}
        alertsOnly={!props.showActivity}
        activity={props.activity}
      />
    </View>
  ) : (
    <View class="min-w-0 flex-row items-baseline gap-2">
      <SubagentIdentity row={row()} testID={props.testID} />
      {row().finished ? (
        <Text testID={sub(props.testID, "elapsed")} class="shrink-0 tabular-nums" style={{ writingDirection: "auto" }}>
          {formatSessionActivityDuration(props.subagentElapsedMs ?? 0, translate)}
        </Text>
      ) : null}
    </View>
  );
}

export function SubagentStatusRow(props: SubagentStatusRowProps) {
  const touch = WorkStatusTouch();
  const row = () => props.row;
  const label = () => row().child.title?.trim() || t("chat.workStatus.subagent.untitled");
  const look = () => props.subagentRowLook ?? RESTING_LOOK;
  const report = () => (row().finished ? row().reportLine : null);
  const ariaLabel = () => {
    const key = look().labelKey;
    return [props.ariaLabel, key ? t(key, {}) : ""].filter(Boolean).join(". ");
  };

  return (
    <WorkStatusRow
      testID={props.testID}
      onClick={props.onClick}
      ariaLabel={ariaLabel()}
      expanded={props.expanded}
      class={row().detached ? "opacity-50" : undefined}
      leading={(
        <View class={`${touch ? "size-5" : "size-[0.8125rem]"} shrink-0 items-center justify-center`}>
          <LookIcon look={look()} testID={props.testID} />
        </View>
      )}
      label={<Text testID={sub(props.testID, "title")} class={`truncate ${row().finished ? "text-oc-title-rest" : "text-foreground"}`} style={{ writingDirection: "auto" }}>{label()}</Text>}
      labelDir="auto"
      detail={row().busy || row().identity || row().finished ? (
        <RowDetail
          row={row()}
          directory={props.directory}
          showActivity={props.showActivity}
          subagentElapsedMs={props.subagentElapsedMs}
          sessionReadDirectory={props.sessionReadDirectory}
          activity={props.activity}
          testID={props.testID}
        />
      ) : undefined}
      tooltip={report() || row().identity ? (
        <View class="flex-col gap-0.5">
          {row().identity ? <Text testID={sub(props.testID, "tooltip-identity")}>{row().identity}</Text> : null}
          {report() ? <Text testID={sub(props.testID, "tooltip-report")} style={{ writingDirection: "auto" }}>{report()}</Text> : null}
        </View>
      ) : undefined}
      value={(
        <>
          {row().blocked ? (
            <WorkStatusValue tone="warning"><Text testID={sub(props.testID, "status")}>{t("chat.workStatus.subagent.needsPermission")}</Text></WorkStatusValue>
          ) : row().asked ? (
            <WorkStatusValue tone="warning"><Text testID={sub(props.testID, "status")}>{t("chat.workStatus.subagent.askedQuestion")}</Text></WorkStatusValue>
          ) : row().busy && props.activityStartedAt !== undefined ? (
            <SessionActivityDuration sessionId={row().child.id} running startedAt={props.activityStartedAt} className="text-[0.6875rem] leading-4" testID={sub(props.testID, "timer")} />
          ) : null}
          {row().busy || row().blocked || row().asked ? (
            <SubagentContextValue child={row().child} directory={props.directory} {...props.context} testID={sub(props.testID, "context")} />
          ) : null}
          {row().tokens > 0 ? (
            <Text testID={sub(props.testID, "tokens")} class="text-[0.6875rem] leading-4 text-muted-foreground" style={{ direction: "ltr", writingDirection: "ltr" }}>{props.formattedTelemetryTokens ?? "0"}</Text>
          ) : null}
          {row().cost > 0 ? (
            <Text testID={sub(props.testID, "cost")} class="text-[0.6875rem] leading-4 text-muted-foreground" style={{ direction: "ltr", writingDirection: "ltr" }}>{formatCost(row().cost)}</Text>
          ) : null}
        </>
      )}
    />
  );
}
