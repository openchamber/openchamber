import { signal, Text, View } from "nsh";

import type { LeadStats } from "@/components/chat/column/useOverview";
import { formatTelemetryDuration } from "@/components/chat/work-status/telemetry";

import { currentIntlLocale, t } from "../lib/i18n";
import { NumberFormat } from "../lib/i18n/intl";
import { cx } from "./class-names";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { LEAD_MICRO } from "./lead-section";
import { Tooltip } from "./tooltip";

type Metric = keyof LeadStats["coverage"];
type MetricView = { key: Metric; icon: IconName | null; value: string; hint: string };

const ROOMY = 384;

const number = (value: number) => new NumberFormat(currentIntlLocale(), { maximumFractionDigits: 12 }).format(value);
const compact = (value: number) => new NumberFormat(currentIntlLocale(), { notation: "compact", maximumFractionDigits: 1 }).format(value);
const money = (value: number, exact = false) => new NumberFormat(currentIntlLocale(), {
  style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: exact ? 12 : 2,
}).format(value);
const sessions = (count: number) => count === 1 ? t("mobile.sessions.project.sessionsSingle") : t("mobile.sessions.project.sessionsPlural", { count: number(count) });

function metricsOf(stats: LeadStats): MetricView[] {
  const { gaps, coverage } = stats;
  const known = (key: Metric) => stats[key] !== null && coverage[key] !== "unknown" && (stats[key] !== 0 || coverage[key] === "complete");
  const unknown = t("quota.value.unknown");
  const missing = (key: "lead.noTime" | "lead.noTokens" | "lead.noCache" | "lead.noCost" | "lead.zero", count?: number) => (
    count && gaps ? t(key, { count: number(count), sessions: sessions(count), total: sessions(gaps.usageSessions), size: number(gaps.usageSessions) }) : ""
  );
  const agents = t("lead.activeAgents", { active: known("activeAgents") ? number(stats.activeAgents) : unknown });
  const remote = gaps?.unknownRemoteActive === 1 ? "lead.remoteOne" : "lead.remote";
  const status = gaps?.unknownActive
    ? t(gaps.unknownRemoteActive === gaps.unknownActive ? remote : "lead.noStatus", { count: number(gaps.unknownActive), sessions: sessions(gaps.unknownActive) })
    : "";
  const scope = [
    gaps?.indexIncomplete ? t("lead.incomplete") : "",
    gaps?.leadMissing ? t("lead.missingLead") : "",
    gaps?.missingLinks ? `${t("lead.missingLinks")}: ${number(gaps.missingLinks)}` : "",
  ];
  const zeroEverywhere = stats.cost === 0 && coverage.cost === "complete" && gaps !== undefined && gaps.usageSessions > 1
    && gaps.missingCost === 0 && gaps.zeroCostSessions === gaps.usageSessions ? gaps.usageSessions : null;
  const view = (key: Metric, icon: IconName | null, value: string, lines: string[]): MetricView => {
    const details = [...lines, ...scope].filter(Boolean);
    if (!gaps && coverage[key] === "partial") details.push(t("lead.stale"));
    return { key, icon, value: known(key) ? value : "—", hint: details.join("\n") };
  };
  return [
    view("activeAgents", "ai-agent", compact(stats.activeAgents), [
      coverage.activeAgents === "partial" && !stats.activeAgents ? t("lead.unconfirmed") : agents,
      known("agents") ? t("lead.totalAgents", { count: number(stats.agents), sessions: sessions(stats.agents) }) : "",
      status,
    ]),
    view("activeMs", "time", formatTelemetryDuration(stats.activeMs), [
      `${t("lead.observed")}: ${known("activeMs") ? formatTelemetryDuration(stats.activeMs) : unknown}`,
      known("activeMs") ? t("lead.overlap") : "",
      missing("lead.noTime", gaps?.missingTime),
    ]),
    view("tokens", "stack", compact(stats.tokens ?? 0), [
      `${t("chat.workStatus.telemetry.tokens")}: ${known("tokens") ? number(stats.tokens ?? 0) : unknown}`,
      gaps?.cacheReadTokens != null ? `${t("contextSidebar.tokens.cacheRead")}: ${number(gaps.cacheReadTokens)}` : "",
      missing("lead.noTokens", gaps?.missingTokens),
      missing("lead.noCache", gaps?.missingCacheRead),
    ]),
    view("cost", known("cost") ? null : "money-dollar-circle", (stats.cost ?? 0) >= 10_000 ? `$${compact(stats.cost ?? 0)}` : money(stats.cost ?? 0),
      zeroEverywhere !== null ? [t("lead.allZero", { count: number(zeroEverywhere), sessions: sessions(zeroEverywhere) })] : [
        stats.cost !== null && coverage.cost !== "unknown" ? t("lead.recorded", { value: money(stats.cost, true) }) : `${t("contextSidebar.stats.cost")}: ${unknown}`,
        stats.cost !== 0 ? missing("lead.zero", gaps?.zeroCostSessions) : "",
        missing("lead.noCost", gaps?.missingCost),
      ]),
  ];
}

export function LeadFooter(props: { stats: LeadStats; testID?: string }) {
  const width = signal(0);
  const shown = signal<Metric | null>(null);
  const roomy = () => width() >= ROOMY;
  return (
    <View testID={props.testID} class="shrink-0 flex-row items-center overflow-hidden border-t border-oc-edge px-2 text-muted-foreground"
      onLayout={({ bounds }) => width.set(bounds.size.width)}>
      <Each of={metricsOf(props.stats)} key={(metric) => metric.key}>
        {(metric, index) => (
          <>
            <If when={index() > 0 && roomy()}><Text class={LEAD_MICRO} accessibilityElementsHidden>·</Text></If>
            <Tooltip side="top" class="max-w-72" open={shown() === metric().key}
              onOpenChange={(open) => { if (open) shown.set(metric().key); else if (shown() === metric().key) shown.set(null); }}
              content={<Text class="whitespace-pre-line text-start">{metric().hint}</Text>}>
              <View testID={props.testID ? `${props.testID}-${metric().key}` : undefined} role="button" accessibilityLabel={metric().hint}
                onPress={() => shown.set(metric().key)}
                class={cx("h-8 shrink-0 flex-row items-center gap-1 rounded-md hover:text-foreground focus-visible:text-foreground pointer-coarse:h-10", roomy() ? "px-2" : "px-1")}>
                <If when={metric().icon}>{(icon) => <Icon name={icon()} class="size-3 shrink-0" />}</If>
                <Text class={cx(LEAD_MICRO, "whitespace-nowrap tabular-nums", metric().key === "activeAgents" && "text-foreground")}>
                  {metric().key === "activeAgents" && roomy() ? t("lead.activeAgents", { active: metric().value }) : metric().value}
                </Text>
              </View>
            </Tooltip>
          </>
        )}
      </Each>
    </View>
  );
}
