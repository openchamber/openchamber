import { signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import type { OverviewState } from "@/components/chat/column/useOverview";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { cx } from "./class-names";
import { Icon } from "./icon";
import { AUTO, LEAD_META, LEAD_MICRO, LeadSection } from "./lead-section";
import { SimpleMarkdownRenderer } from "./markdown-renderer";

export type LeadOverviewData = NonNullable<OverviewState["data"]>;
export type OpenLeadSession = (sessionId: string, messageId?: string, machineId?: string | null) => void;

function Disclosure(props: { title: string; detail?: string; children: () => JSX.Element }) {
  const expanded = signal(false);
  return (
    <View>
      <View role="button" accessibilityLabel={props.title} accessibilityState={{ expanded: expanded() }} onPress={() => expanded.set(!expanded())}
        class="min-h-7 w-full min-w-0 flex-row items-center gap-1.5 rounded-md px-1 py-1 text-foreground/80 hover:bg-interactive-hover/50 hover:text-foreground focus-visible:bg-interactive-hover/50 pointer-coarse:min-h-11">
        <Icon name="arrow-right-s" class={cx("size-3.5 shrink-0 text-muted-foreground transition-transform", expanded() ? "rotate-90" : "rtl:rotate-180")} />
        <View class="min-w-0 flex-1">
          <Text class={LEAD_META} style={AUTO}>{props.title}</Text>
          <If when={props.detail}>{(detail) => <Text class={cx(LEAD_MICRO, "text-muted-foreground")}>{detail()}</Text>}</If>
        </View>
      </View>
      <If when={expanded()}>
        <View class="mb-1.5 ms-5 items-start gap-2 rounded-lg bg-oc-tile px-3 py-2.5">{props.children()}</View>
      </If>
    </View>
  );
}

export function LeadSources(props: {
  data: LeadOverviewData;
  evidence: LeadOverviewData["evidence"];
  updates: readonly string[];
  goal: string | null;
  date: (at: number) => string;
  status: (state: string) => string;
  open: OpenLeadSession;
  testID?: string;
}) {
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const agentOf = (sessionId: string) => props.data.directions?.flatMap((direction) => direction.sessions).find((agent) => agent.sessionId === sessionId);
  const titleOf = (item: LeadOverviewData["evidence"][number]) => {
    const source = t(item.source === "session" ? "lead.report" : item.source === "quota" ? "lead.quota" : "lead.pool");
    const title = item.title || (item.sessionId && agentOf(item.sessionId)?.title) || (item.poolId && props.data.pools.find((pool) => pool.poolId === item.poolId)?.goal);
    return title ? `${source} · ${title}` : source;
  };
  const count = () => props.evidence.length + props.updates.length;
  return (
    <View testID={props.testID}>
      <If when={props.goal}>
        {(goal) => (
          <LeadSection testID={id("goal")} kind="goal">
            {() => <Text class={cx(LEAD_META, "ms-2 px-3 py-1 text-foreground")} style={AUTO}>{goal()}</Text>}
          </LeadSection>
        )}
      </If>
      <If when={count() > 0}>
        <LeadSection testID={id("list")} kind="sources" count={count()}>
          {() => (
            <View>
              <If when={props.updates.length > 0}>
                <Disclosure title={t("chat.leadDigest.news")}>
                  {() => <Each of={props.updates}>{(item) => <SimpleMarkdownRenderer content={item()} className={cx(LEAD_META, "text-foreground")} enableFileReferences={false} />}</Each>}
                </Disclosure>
              </If>
              <Each of={props.evidence} key={(item) => item.id}>
                {(item) => (
                  <Disclosure title={titleOf(item())} detail={[item().machine, props.status(item().state), props.date(item().at)].filter(Boolean).join(" · ")}>
                    {() => (
                      <>
                        <SimpleMarkdownRenderer content={item().text} className={cx(LEAD_META, "text-foreground")} enableFileReferences={false} />
                        <If when={item().sessionId}>
                          {(sessionId) => <Button size="xs" variant="outline" label={t("subagents.panel.openSession")}
                            onPress={() => props.open(sessionId(), undefined, item().machineId ?? agentOf(sessionId())?.machineId)} />}
                        </If>
                      </>
                    )}
                  </Disclosure>
                )}
              </Each>
            </View>
          )}
        </LeadSection>
      </If>
    </View>
  );
}
