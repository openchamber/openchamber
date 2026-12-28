import { signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import { directionLabel, outcome, type leadPresentation } from "@/components/chat/column/leadPresentation";
import type { LeadDirection, OverviewState } from "@/components/chat/column/useOverview";
import { useAgentWaits } from "@/hooks/useAgentWaits";
import { openSessionLink, openSessionOnMachine } from "@/lib/router/openSessionFromRoute";

import { t } from "../../lib/i18n";
import { ChildOpensHere } from "../surfaces/open-child";
import { useHook } from "../../state/hooks/use-hook";
import { Button } from "../../ui/button";
import { cx } from "../../ui/class-names";
import { Icon } from "../../ui/icon";
import { AUTO, LEAD_LABEL, LEAD_META, LEAD_MICRO, LeadSection } from "../../ui/lead-section";
import { LeadSources, type OpenLeadSession } from "../../ui/lead-sources";
import { SimpleMarkdownRenderer } from "../../ui/markdown-renderer";
import { rowTooltip } from "../../ui/row-tooltip";
import { SessionActivityIndicator } from "../../ui/session-activity-indicator";
import { Spinner } from "../../ui/spinner";
import { leadDate } from "./lead-date";
import { LeadPool } from "./lead-pool";

type Decision = LeadDirection["decisions"][number];
type Agent = LeadDirection["sessions"][number];

const NARROW = 384;

function statusLabel(state: string): string {
  switch (state) {
    case "completed":
    case "done": return t("chat.leadDigest.track.done");
    case "running": return t("chat.leadDigest.track.working");
    case "paused": return t("chat.goal.status.paused");
    case "waiting": return t("chat.leadDigest.track.waiting");
    case "needs-decision": return t("chat.leadDigest.track.needsLead");
    case "error":
    case "failed": return t("chat.leadDigest.track.failed");
    case "stopped": return t("multirun.overview.status.stopped");
    case "stopping": return t("lead.poolStopping");
    case "queued": return t("chat.workflow.agent.queued");
    case "blocked": return t("chat.goal.status.blocked");
    case "cancelled": return t("chat.statusRow.todo.status.cancelled");
    default: return state;
  }
}

export function DirectionMark(props: { closed: boolean; class?: string }) {
  return <Icon name={props.closed ? "checkbox-circle" : "record-circle"} class={cx("size-3 shrink-0", props.closed ? "text-status-success" : "text-status-info", props.class)} />;
}

function Agents(props: { agents: Agent[]; open: OpenLeadSession; testID?: string }) {
  const width = signal(Number.POSITIVE_INFINITY);
  const waits = useHook(() => useAgentWaits(props.agents));
  return (
    <View onLayout={({ bounds }) => width.set(bounds.size.width)}>
      <Text role="header" class={cx(LEAD_MICRO, "text-muted-foreground")}>{t("chat.autocomplete.tabs.agents")}</Text>
      <Each of={props.agents} key={(agent) => `${agent.machineId ?? ""}:${agent.sessionId}`}>
        {(agent, index) => {
          const title = () => agent().title || agent().sessionId;
          const stacked = () => Boolean(agent().active) && width() <= NARROW;
          return (
            <View
              testID={props.testID ? `${props.testID}-${agent().sessionId}` : undefined}
              role="button"
              accessibilityLabel={title()}
              onPress={() => props.open(agent().sessionId, undefined, agent().machineId)}
              class="min-h-8 w-full flex-row items-center gap-2 rounded-md px-1 hover:bg-interactive-hover focus-visible:bg-interactive-hover pointer-coarse:min-h-11"
            >
              <Icon name="ai-agent" class="size-3.5 shrink-0 text-muted-foreground" />
              <View class={cx("min-w-0 flex-1", stacked() ? "flex-col py-1" : "flex-row items-center gap-2")}>
                <Text tooltip={rowTooltip(title())} class={cx(LEAD_META, "min-w-0 text-foreground", !stacked() && "flex-1")} style={{ ...AUTO, numberOfLines: stacked() ? 2 : 1 }}>{title()}</Text>
                <If when={agent().machine}>
                  {(machine) => (
                    <Text tooltip={rowTooltip(machine())} class={cx(stacked() ? LEAD_MICRO : LEAD_META, "truncate text-muted-foreground", !stacked() && "max-w-[40%]")}>{machine()}</Text>
                  )}
                </If>
              </View>
              <If when={agent().active}>
                <View class="shrink-0 flex-row items-center gap-1">
                  <View class="size-1.5 rounded-full bg-status-info" accessibilityElementsHidden />
                  <Text class={cx(LEAD_MICRO, "text-status-info")}>{t("multirun.overview.status.working")}</Text>
                </View>
              </If>
              <If when={agent().active ? null : waits()[index()]}>
                {(state) => <SessionActivityIndicator state={state()} tooltip />}
              </If>
              <Icon name="arrow-right-s" class="size-3.5 shrink-0 text-muted-foreground rtl:rotate-180" />
            </View>
          );
        }}
      </Each>
    </View>
  );
}

function DecisionRow(props: { item: Decision; last: boolean; open: (messageId: string) => void }) {
  return (
    <View class={cx("relative items-start gap-1 ps-8 pe-2", props.last ? "pb-1" : "pb-4")}>
      <If when={!props.last}><View class="absolute start-4 top-2.5 -bottom-2.5 w-px bg-interactive-border" accessibilityElementsHidden /></If>
      <View class="absolute start-[0.84375rem] top-[0.4375rem] size-1.5 rounded-full bg-muted-foreground" accessibilityElementsHidden />
      <Text role="header" class={cx(LEAD_META, "font-semibold text-foreground")} style={AUTO}>{props.item.topic}</Text>
      <Text class={cx(LEAD_MICRO, "text-muted-foreground")}>
        {[
          t(props.item.authority === "user" ? "review.card.you" : "sessions.sidebar.session.leadMark"),
          leadDate(props.item.at),
          props.item.supersededBy ? t("lead.replaced") : "",
        ].filter(Boolean).join(" · ")}
      </Text>
      <Text class={cx(LEAD_META, "text-foreground")} style={AUTO}>{props.item.decision}</Text>
      <If when={props.item.reason}>{(reason) => <Text class={cx(LEAD_META, "text-muted-foreground")} style={AUTO}>{reason()}</Text>}</If>
      <If when={props.item.note !== props.item.decision ? props.item.note : undefined}>{(note) => <Text class={cx(LEAD_META, "text-foreground")} style={AUTO}>{note()}</Text>}</If>
      <If when={props.item.messageId}>
        {(messageId) => <Button size="xs" variant="link" label={t("subagents.panel.openSession")} onPress={() => props.open(messageId())} />}
      </If>
    </View>
  );
}

export function LeadResults(props: {
  overview: OverviewState;
  sessionId: string;
  directory: string;
  direction?: LeadDirection;
  presentation: ReturnType<typeof leadPresentation>;
  onNavigate?: () => void;
  children?: JSX.Element;
  testID?: string;
}) {
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const data = () => props.overview.data;
  const busy = () => props.overview.busy;
  const scope = () => props.direction ?? data();
  const lines = () => (props.direction ? outcome(props.direction) : []);
  const before = () => (props.direction ? null : data()?.nextBefore ?? null);
  const opensHere = ChildOpensHere();
  const open: OpenLeadSession = (sessionId, messageId, machineId) => {
    if (machineId) {
      void openSessionOnMachine(sessionId, machineId).then((opened) => { if (opened) props.onNavigate?.(); });
      return;
    }
    props.onNavigate?.();
    if (opensHere && !messageId) opensHere(sessionId);
    else void openSessionLink(sessionId, messageId ?? null);
  };
  const heading = () => {
    const label = props.direction ? directionLabel(props.direction) : "";
    return label && label !== props.direction?.goal && !lines().includes(label) ? label : "";
  };
  const goalLeft = (state: LeadDirection["state"]) => {
    const goal = props.direction?.goal;
    return goal && props.direction?.state === state && !lines().includes(goal.trim()) ? goal : null;
  };
  return (
    <View testID={props.testID} class="gap-4">
      <If when={props.overview.failed || data()?.stale}>
        <View accessibilityLiveRegion="polite" class="flex-row flex-wrap items-center gap-2">
          <Text class={cx(LEAD_META, "text-muted-foreground")}>{t("lead.stale")}</Text>
          <Button variant="outline" size="xs" label={t("contextPanel.preview.actions.retry")} onPress={() => props.overview.reload()} />
        </View>
      </If>
      <If when={props.direction}>
        {(direction) => (
          <>
            <View class="gap-1.5">
              <If when={heading()}>{(text) => <Text role="header" class={cx(LEAD_LABEL, "font-medium text-foreground")} style={AUTO}>{text()}</Text>}</If>
              <View class="flex-row flex-wrap items-center gap-1.5">
                <DirectionMark closed={direction().state === "closed"} />
                <Text class={cx(LEAD_MICRO, "text-muted-foreground")}>
                  {`${t(direction().state === "closed" ? "chat.todo.completed" : "chat.goal.status.active")} · ${leadDate(direction().closedAt ?? direction().updatedAt)}`}
                </Text>
              </View>
              <Each of={lines()}>{(line) => <SimpleMarkdownRenderer content={line()} className={cx(LEAD_META, "text-foreground")} enableFileReferences={false} />}</Each>
              <If when={goalLeft("active")}>{(goal) => <Text class={cx(LEAD_META, "text-muted-foreground")} style={AUTO}>{goal()}</Text>}</If>
            </View>
            <If when={direction().sessions.length > 0}><Agents testID={id("agent")} agents={direction().sessions} open={open} /></If>
          </>
        )}
      </If>
      <If when={!props.direction && !data() && busy()}><Spinner class="size-3.5" /></If>
      <Each of={scope()?.pools} key={(pool) => pool.poolId}>
        {(pool) => <LeadPool testID={id(`pool-${pool().poolId}`)} pool={pool()} sessionId={props.sessionId} directory={props.directory} status={statusLabel} open={open} />}
      </Each>
      <View>
        {props.children}
        <If when={scope()?.decisions.length}>
          <LeadSection testID={id("decisions")} kind="decisions" count={scope()?.decisions.length} more={before() !== null}>
            {() => (
              <>
                <View class="pt-1">
                  <Each of={scope()?.decisions} key={(item) => item.id}>
                    {(item, index) => (
                      <DecisionRow item={item()} last={index() + 1 === scope()?.decisions.length} open={(messageId) => open(props.sessionId, messageId)} />
                    )}
                  </Each>
                </View>
                <If when={before()}>
                  {(cursor) => (
                    <View class="items-start">
                      <Button testID={id("older")} variant="outline" size="sm" disabled={busy() !== null} onPress={() => void props.overview.run({ before: cursor() })}>
                        <Text>{t("inlineComment.actions.showMore")}</Text>
                        <If when={busy() === "older"}><Spinner class="size-3" /></If>
                      </Button>
                    </View>
                  )}
                </If>
              </>
            )}
          </LeadSection>
        </If>
        <If when={data()}>
          {(current) => (
            <LeadSources testID={id("sources")} data={current()} evidence={scope()?.evidence ?? []} updates={props.direction ? [] : props.presentation.updates}
              goal={goalLeft("closed")} date={leadDate} status={statusLabel} open={open} />
          )}
        </If>
      </View>
    </View>
  );
}
