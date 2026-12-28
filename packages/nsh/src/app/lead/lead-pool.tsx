import { signal, Text, View } from "nsh";

import type { LeadDirection } from "@/components/chat/column/useOverview";
import { queueSchema, taskSchema, usePoolDetails } from "@/hooks/usePoolDetails";

import { t } from "../../lib/i18n";
import { useHook } from "../../state/hooks/use-hook";
import { Button } from "../../ui/button";
import { cx } from "../../ui/class-names";
import { Icon } from "../../ui/icon";
import { AUTO, LEAD_META, LEAD_MICRO } from "../../ui/lead-section";
import type { OpenLeadSession } from "../../ui/lead-sources";
import { Spinner } from "../../ui/spinner";

type Queue = ReturnType<typeof queueSchema.parse>;
type Task = Queue["tasks"][number];
type PoolProps = {
  sessionId: string;
  directory: string;
  pool: LeadDirection["pools"][number];
  status: (state: string) => string;
  open: OpenLeadSession;
  testID?: string;
};

const GROUPS = ["running", "blocked", "queued", "done", "cancelled"] as const;
const DOT = { running: "bg-status-info", blocked: "bg-status-warning", queued: "bg-muted-foreground", done: "bg-status-success", cancelled: "bg-muted-foreground" } as const;
const PAGE = 10;

function ReadState(props: { failed: boolean; loading: boolean; reload: () => void }) {
  return (
    <>
      <If when={props.failed}>
        <View accessibilityLiveRegion="polite" class="flex-row flex-wrap items-center gap-2 py-2">
          <Text class={cx(LEAD_META, "text-muted-foreground")}>{t("lead.poolUnavailable")}</Text>
          <Button variant="outline" size="sm" label={t("contextPanel.preview.actions.retry")} onPress={props.reload} />
        </View>
      </If>
      <If when={!props.failed && props.loading}><Spinner class="my-2 size-4" /></If>
    </>
  );
}

function Line(props: { text: string | null | undefined; label?: string; muted?: boolean }) {
  return (
    <If when={props.text}>
      {(text) => (
        <Text class={cx(LEAD_META, props.muted ? "text-muted-foreground" : "text-foreground")} style={AUTO}>
          {props.label ? <Text class="text-muted-foreground">{`${props.label} · `}</Text> : null}
          {text()}
        </Text>
      )}
    </If>
  );
}

function TaskDetails(props: { queue: Queue; directory: string; task: Task }) {
  const supplied = () => {
    const detail = props.queue.details;
    return detail?.key === props.task.key && detail.poolId === props.queue.poolId && detail.sessionId === props.queue.sessionId
      && detail.revision === props.queue.revision ? detail : undefined;
  };
  const state = useHook(() => usePoolDetails(props.queue, props.directory, taskSchema, props.task.key, undefined, supplied()));
  const shown = () => {
    const data = state().data;
    return data && data.revision >= props.queue.revision ? data : undefined;
  };
  return (
    <View class="gap-2 px-2 pb-2.5">
      <ReadState failed={state().failed} loading={!shown()} reload={() => state().reload()} />
      <If when={shown()}>
        {(data) => (
          <>
            <Line text={data().brief} />
            <Line text={data().acceptance} muted />
            <Line text={data().dependsOn.join(", ")} label={t("lead.poolDependencies")} />
            <Line text={data().resources.join(", ")} label={t("lead.poolResources")} />
            <Line text={data().question} />
            <Line text={data().answer} />
            <If when={data().summary}>
              <View>
                <Text role="header" class={cx(LEAD_META, "text-muted-foreground")}>{t("workflows.panel.view.result")}</Text>
                <Line text={data().summary} />
              </View>
            </If>
            <If when={data().evidence?.length}>
              <View>
                <Text role="header" class={cx(LEAD_META, "text-muted-foreground")}>{t("lead.evidence")}</Text>
                <View class="gap-1">
                  <Each of={data().evidence} key="index">
                    {(entry) => (
                      <View class="flex-row">
                        <View class="ms-px me-[0.6875rem] mt-2 size-1 shrink-0 rounded-full bg-foreground" accessibilityElementsHidden />
                        <Text class={cx(LEAD_META, "min-w-0 flex-1 text-foreground")} style={AUTO}>{entry()}</Text>
                      </View>
                    )}
                  </Each>
                </View>
              </View>
            </If>
          </>
        )}
      </If>
    </View>
  );
}

function PoolQueue(props: PoolProps) {
  const selected = signal<string | undefined>(undefined);
  const limits = signal<Partial<Record<Task["state"], number>>>({});
  const request = () => ({ sessionId: props.sessionId, poolId: props.pool.poolId, revision: props.pool.revision });
  const state = useHook(() => usePoolDetails(request(), props.directory, queueSchema, undefined, selected()));
  const groups = () => {
    const tasks = state().data?.tasks ?? [];
    return GROUPS.map((kind) => ({ kind, tasks: tasks.filter((task) => task.state === kind) })).filter((group) => group.tasks.length > 0);
  };
  const limit = (kind: Task["state"]) => limits()[kind] ?? PAGE;
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const row = (task: () => Task) => {
    const expanded = () => selected() === task().key;
    return (
      <View class={cx("rounded-md", expanded() && "bg-tile-inset")}>
        <View
          testID={id(`task-${task().key}`)}
          role="button"
          accessibilityLabel={task().key}
          accessibilityState={{ expanded: expanded() }}
          class="min-h-11 w-full rounded-md px-2 py-1.5 hover:bg-interactive-hover/50 focus-visible:bg-interactive-hover/50"
          onPress={() => selected.set(expanded() ? undefined : task().key)}
        >
          <View class="flex-row items-center gap-2">
            <Text class={cx(LEAD_META, "min-w-0 flex-1 font-medium text-foreground")}>{task().key}</Text>
            <Icon name={expanded() ? "arrow-down-s" : "arrow-right-s"} class="size-3.5 shrink-0 text-muted-foreground" />
          </View>
          <If when={!expanded()}><Text class={cx(LEAD_META, "text-foreground")} style={{ ...AUTO, numberOfLines: 2 }}>{task().brief}</Text></If>
          <Text class={cx(LEAD_MICRO, "text-muted-foreground")}>{[task().role, task().model, task().machine].filter(Boolean).join(" · ")}</Text>
          <If when={!expanded() && task().question}>
            <Text class={cx(LEAD_META, "text-muted-foreground")} style={{ ...AUTO, numberOfLines: 2 }}>{task().question ?? ""}</Text>
          </If>
          <If when={!expanded() && task().waiting.length > 0}>
            <Text class={cx(LEAD_META, "text-muted-foreground")}>{`${t("lead.poolWaiting")} · ${task().waiting.join(", ")}`}</Text>
          </If>
        </View>
        <If when={expanded() ? state().data : undefined}>
          {(queue) => <TaskDetails queue={queue()} directory={props.directory} task={task()} />}
        </If>
        <If when={expanded() ? task().sessionId : undefined}>
          {(worker) => (
            <View class="items-start px-2 pb-2">
              <Button size="sm" variant="outline" onPress={() => props.open(worker(), undefined, task().machineId)}>
                <Icon name="ai-agent" class="size-3.5" />
                <Text>{t("subagents.panel.openSession")}</Text>
              </Button>
            </View>
          )}
        </If>
      </View>
    );
  };
  return (
    <View class="gap-3 px-2 pb-2">
      <ReadState failed={state().failed} loading={(state().data?.revision ?? -1) < props.pool.revision} reload={() => state().reload()} />
      <Each of={groups()} key={(group) => group.kind}>
        {(group) => (
          <View>
            <View class="flex-row items-center gap-1.5 px-2 pb-1">
              <View class={cx("size-1.5 rounded-full", DOT[group().kind])} accessibilityElementsHidden />
              <Text role="header" class={cx(LEAD_MICRO, "text-muted-foreground")}>{`${props.status(group().kind)} · ${group().tasks.length}`}</Text>
            </View>
            <Each of={group().tasks.slice(0, limit(group().kind))} key={(task) => task.key}>{row}</Each>
            <If when={group().tasks.length > limit(group().kind)}>
              <View class="items-start">
                <Button size="sm" variant="ghost" label={`${t("inlineComment.actions.showMore")} · ${group().tasks.length - limit(group().kind)}`}
                  onPress={() => limits.set({ ...limits(), [group().kind]: limit(group().kind) + PAGE })} />
              </View>
            </If>
          </View>
        )}
      </Each>
    </View>
  );
}

export function LeadPool(props: PoolProps) {
  const expanded = signal(false);
  const share = () => (100 * props.pool.done) / (props.pool.total || 1);
  return (
    <View testID={props.testID} class="rounded-[10.4px] bg-oc-tile">
      <View
        testID={props.testID ? `${props.testID}-toggle` : undefined}
        role="button"
        accessibilityLabel={props.pool.goal}
        accessibilityState={{ expanded: expanded() }}
        onPress={() => expanded.set(!expanded())}
        class="w-full gap-1.5 rounded-[10.4px] px-4 py-3 hover:bg-tile-inset focus-visible:bg-tile-inset"
      >
        <View class="flex-row items-center gap-2">
          <Text class={cx(LEAD_MICRO, "min-w-0 flex-1 text-muted-foreground")}>{`${t("lead.pool")} · ${props.status(props.pool.state)}`}</Text>
          <Icon name={expanded() ? "arrow-down-s" : "arrow-right-s"} class="size-4 shrink-0 text-muted-foreground" />
        </View>
        <Text class={cx(LEAD_META, "font-medium text-foreground")} style={expanded() ? AUTO : { ...AUTO, numberOfLines: 2 }}>{props.pool.goal}</Text>
        <View role="progressbar" accessibilityLabel={props.pool.goal} accessibilityValue={{ min: 0, max: props.pool.total || 1, now: props.pool.done }}
          class="h-1 w-full flex-row overflow-hidden rounded-full bg-tile-inset">
          <View class="h-full rounded-full bg-status-success" style={{ width: `${share()}%` }} />
        </View>
        <Text class={cx(LEAD_META, "tabular-nums text-muted-foreground")}>
          {[
            t("subagents.panel.summary", { done: props.pool.done, total: props.pool.total }),
            t("chat.leadDigest.summary.working", { count: props.pool.running }),
            `${t("chat.goal.status.blocked")} ${props.pool.blocked}`,
          ].join(" · ")}
        </Text>
      </View>
      <If when={expanded()}><PoolQueue {...props} /></If>
    </View>
  );
}
