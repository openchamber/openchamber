import { Canvas, cleanup, Clipboard, reduceMotion, Scroll, signal, Text, token, View } from "nsh";
import type { JSX } from "nsh";

import { t } from "../../lib/i18n";
import { Button } from "../button";
import { Icon } from "../icon";
import type { IconName } from "../icon";
import { MEMORY_LIMITS } from "./memory-debug.states";
import type {
  DebugMessage,
  DebugSession,
  DebugTab,
  RequestsInFlightSnapshot,
  SessionMemoryState,
  StreamPerfSnapshot,
} from "./memory-debug.states";

export const memoryDebugStrings = {
  get title() { return t("memoryDebugPanel.title"); },
  tabs: {
    get memory() { return t("memoryDebugPanel.tabs.memory"); },
    get streaming() { return t("memoryDebugPanel.tabs.streaming"); },
    get requests() { return t("memoryDebugPanel.tabs.requests"); },
  },
  get sessionsInMemory() { return t("memoryDebugPanel.section.sessionsInMemory"); },
  get uiStreamingMetrics() { return t("memoryDebugPanel.section.uiStreamingMetrics"); },
  get vscodeBridgeMetrics() { return t("memoryDebugPanel.section.vscodeBridgeMetrics"); },
  get noUiSamples() { return t("memoryDebugPanel.section.noUiSamples"); },
  get noVscodeSamples() { return t("memoryDebugPanel.section.noVscodeSamples"); },
  get totalMessages() { return t("memoryDebugPanel.metric.totalMessages"); },
  get cachedSessions() { return t("memoryDebugPanel.metric.cachedSessions"); },
  get userMessages() { return t("memoryDebugPanel.metric.userMessages"); },
  get assistantMessages() { return t("memoryDebugPanel.metric.assistantMessages"); },
  get viewportWindow() { return t("memoryDebugPanel.metric.viewportWindow"); },
  get zombieTimeout() { return t("memoryDebugPanel.metric.zombieTimeout"); },
  get githubTotalRequests() { return t("memoryDebugPanel.metric.githubTotalRequests"); },
  get metrics() { return t("memoryDebugPanel.metric.metrics"); },
  get samples() { return t("memoryDebugPanel.metric.samples"); },
  get lastUpdate() { return t("memoryDebugPanel.metric.lastUpdate"); },
  get uiMetrics() { return t("memoryDebugPanel.metric.uiMetrics"); },
  get vscodeMetrics() { return t("memoryDebugPanel.metric.vscodeMetrics"); },
  get messageListRenders() { return t("memoryDebugPanel.metric.messageListRenders"); },
  get messageListStreamRenders() { return t("memoryDebugPanel.metric.messageListStreamRenders"); },
  get chatMessageRenders() { return t("memoryDebugPanel.metric.chatMessageRenders"); },
  get chatMessageStreamRenders() { return t("memoryDebugPanel.metric.chatMessageStreamRenders"); },
  get chatMessageStaticDuringStream() { return t("memoryDebugPanel.metric.chatMessageStaticDuringStream"); },
  get chatMessageStaticOutsideActiveTurn() { return t("memoryDebugPanel.metric.chatMessageStaticOutsideActiveTurn"); },
  get logState() { return t("memoryDebugPanel.actions.logState"); },
  get copyJson() { return t("memoryDebugPanel.actions.copyJson"); },
  get logCurrentState() { return t("memoryDebugPanel.tooltip.logCurrentState"); },
  get copied() { return t("memoryDebugPanel.streaming.copy.copied"); },
  get copyFailed() { return t("memoryDebugPanel.streaming.copy.failed"); },
  get copyHint() { return t("memoryDebugPanel.streaming.copy.hint"); },
  get inFlight() { return t("memoryDebugPanel.requests.inFlight"); },
  get peak() { return t("memoryDebugPanel.requests.peak"); },
  get duration() { return t("memoryDebugPanel.requests.duration"); },
  get totalRequests() { return t("memoryDebugPanel.requests.totalRequests"); },
  get tracking() { return t("memoryDebugPanel.requests.tracking"); },
  get now() { return t("memoryDebugPanel.requests.now"); },
  get noSamples() { return t("memoryDebugPanel.requests.noSamples"); },
  get percentileChartLabel() { return t("memoryDebugPanel.requests.percentileChartLabel"); },
  get idle() { return t("memoryDebugPanel.common.idle"); },
  get live() { return t("memoryDebugPanel.common.live"); },
  get notAvailable() { return t("memoryDebugPanel.common.notAvailable"); },
  get untitled() { return t("memoryDebugPanel.common.untitled"); },
  messagesValue: (count: number) => t("memoryDebugPanel.metric.messagesValue", { count }),
  minutesValue: (count: number) => t("memoryDebugPanel.metric.minutesValue", { count }),
  msgsValue: (count: number) => t("memoryDebugPanel.metric.msgsValue", { count }),
  roleMsgsValue: (user: number, assistant: number) => t("memoryDebugPanel.metric.roleMsgsValue", { user, assistant }),
  countValue: (value: number) => t("memoryDebugPanel.metric.countValue", { value }),
  avgValue: (value: number) => t("memoryDebugPanel.metric.avgValue", { value }),
  maxValue: (value: number) => t("memoryDebugPanel.metric.maxValue", { value }),
  totalValue: (value: number) => t("memoryDebugPanel.metric.totalValue", { value }),
  chartLabel: (peak: number) => t("memoryDebugPanel.requests.chartLabel", { peak }),
  windowHint: (seconds: number) => t("memoryDebugPanel.requests.windowHint", { seconds }),
  get copyStreaming() { return t("memoryDebugPanel.actions.copyJson"); },
  get resetStreaming() { return t("session.newWorktree.actions.reset"); },
  get resetRequests() { return t("session.newWorktree.actions.reset"); },
  get close() { return t("dialog.common.actions.close"); },
};

export const COPY_STATE_MS = 1500;
export const BLINK_MS = 1000;

const TAB_ICON = {
  memory: "database-2",
  streaming: "bar-chart-box",
  requests: "pulse",
} satisfies Record<DebugTab, IconName>;

export function formatDuration(durationMs: number): string {
  if (durationMs < 1000) return `${Math.round(durationMs)}ms`;
  const seconds = durationMs / 1000;
  if (seconds < 60) return `${seconds.toFixed(1)}s`;
  const minutes = Math.floor(seconds / 60);
  const remainderSeconds = Math.round(seconds % 60);
  return `${minutes}m ${remainderSeconds}s`;
}

export function formatSeconds(durationMs: number): string {
  return `${(durationMs / 1000).toFixed(2)} s`;
}

export type MemoryDebugIDs = Partial<{
  panel: string;
  title: string;
  tabs: string;
  tab: (tab: DebugTab) => string;
  card: (at: number) => string;
  cardLabel: (at: number) => string;
  cardValue: (at: number) => string;
  sessionRow: (at: number) => string;
  sessionTitle: (at: number) => string;
  logState: string;
  copyRow: string;
  copyHint: string;
  copyJson: string;
  perfEntry: (at: number) => string;
  perfMetric: (at: number) => string;
  chart: (at: number) => string;
}>;

type MessageRoleCounts = { user: number; assistant: number; total: number };

type MemoryDebugLogState = {
  sessions: DebugSession[];
  currentSessionId: string | null;
  cachedSessions: string[];
  messageRoleCounts: MessageRoleCounts;
  sessionMessageRoleCounts: (MessageRoleCounts & { id: string; title: string })[];
  memoryStates: Record<string, SessionMemoryState>;
};

export type MemoryDebugPanelProps = {
  onClose?: () => void;
  defaultTab?: DebugTab;
  currentSessionId: string | null;
  sessions: DebugSession[];
  messages: Record<string, DebugMessage[]>;
  sessionMemoryState: Record<string, SessionMemoryState>;
  totalGitHubRequests: number;
  limits?: typeof MEMORY_LIMITS;
  streamSnapshot: StreamPerfSnapshot;
  vscodeStreamSnapshot: StreamPerfSnapshot;
  requestsSnapshot: RequestsInFlightSnapshot;
  onResetStreamPerf?: () => void;
  onResetRequests?: () => void;
  onCopyStreamingDebug?: () => boolean | Promise<boolean>;
  onLogState?: (state: MemoryDebugLogState) => void;
  testIDs?: MemoryDebugIDs;
};

type CardCounter = { next: () => number };

function counter(): CardCounter {
  let at = 0;
  return { next: () => at++ };
}

function MetricCard(props: { label: string; value: string | number; tight?: boolean; cards: CardCounter; ids?: MemoryDebugIDs; valueID?: boolean }) {
  const at = props.cards.next();
  return (
    <View testID={props.ids?.card?.(at)} class="min-w-0 flex-1 rounded-[7px] bg-debug-card-bg p-2">
      <View testID={props.ids?.cardLabel?.(at)} class="items-start text-surface-muted-foreground">
        <Text class="text-[12.5px] leading-[18px]">{props.label}</Text>
      </View>
      <View testID={props.valueID === false ? undefined : props.ids?.cardValue?.(at)} class="items-start text-surface-foreground">
        <Text class={`text-[14px] font-semibold ${props.tight ? "leading-[18px]" : "leading-[21px]"}`}>{String(props.value)}</Text>
      </View>
    </View>
  );
}

function Grid(props: { columns: number; children: JSX.Element[] }) {
  const rows: JSX.Element[][] = [];
  props.children.forEach((child, at) => {
    if (at % props.columns === 0) rows.push([]);
    rows[rows.length - 1].push(child);
  });
  return (
    <View class="gap-2">
      {rows.map((row) => (
        <View class="flex-row items-start gap-2">{row}</View>
      ))}
    </View>
  );
}

function Meta(props: { children: string; class?: string }) {
  return <Text class={`text-[12.5px] leading-[18px] ${props.class ?? ""}`}>{props.children}</Text>;
}

function StreamingIcon() {
  const second = signal(0);
  const timer = setInterval(() => second.set(second() + 1), BLINK_MS);
  cleanup(() => clearInterval(timer));
  const dim = () => !reduceMotion() && second() % 2 === 1;
  return <Icon name="pulse" class={`size-3 text-status-info ${dim() ? "opacity-40" : ""}`} />;
}

function Bubble(props: { text: string }) {
  return (
    <View class="max-w-80 rounded-md bg-popover px-2 py-1 text-popover-foreground">
      <Text class="text-[12px] leading-[16px]">{props.text}</Text>
    </View>
  );
}

type LineSeries = { samples: number[]; color: string; filled?: string };

function LineChart(props: { series: () => LineSeries[]; peak: number; windowSeconds: number; label: string; maxLabel: string; testID?: string }) {
  const height = 56;
  const padTop = 4;
  return (
    <View class="relative w-full">
      <View class="pointer-events-none absolute start-0 top-0 text-surface-muted-foreground">
        <Meta>{props.maxLabel}</Meta>
      </View>
      <Canvas
        testID={props.testID}
        role="image"
        accessibilityLabel={props.label}
        class="h-14 w-full"
        draw={(cx, size) => {
          const series = props.series();
          const n = series.reduce((max, line) => Math.max(max, line.samples.length), 0);
          const sx = size.width / props.windowSeconds;
          const sy = size.height / height;
          const scale = props.peak > 0 ? (height - padTop) / props.peak : 0;
          const x = (at: number) => (props.windowSeconds - n + at) * sx;
          const y = (value: number) => (height - value * scale) * sy;
          cx.strokeStyle = token("interactive-border");
          cx.lineWidth = 1;
          cx.beginPath();
          cx.moveTo(0, size.height);
          cx.lineTo(size.width, size.height);
          cx.stroke();
          for (const line of series) {
            if (line.samples.length === 0) continue;
            if (line.filled) {
              cx.fillStyle = line.filled;
              cx.beginPath();
              cx.moveTo(x(0), size.height);
              line.samples.forEach((value, at) => cx.lineTo(x(at), y(value)));
              cx.lineTo(x(line.samples.length - 1), size.height);
              cx.closePath();
              cx.fill();
            }
            cx.strokeStyle = line.color;
            cx.lineWidth = 1.5;
            cx.lineJoin = "round";
            cx.lineCap = "round";
            cx.beginPath();
            line.samples.forEach((value, at) => (at === 0 ? cx.moveTo(x(at), y(value)) : cx.lineTo(x(at), y(value))));
            cx.stroke();
          }
        }}
      />
    </View>
  );
}

function Divided(props: { children: JSX.Element; class?: string }) {
  return <View class={`border-t border-interactive-border pt-2 ${props.class ?? ""}`}>{props.children}</View>;
}

function PerfSection(props: { title: string; snapshot: StreamPerfSnapshot; emptyLabel: string; cards: CardCounter; entries: CardCounter; ids?: MemoryDebugIDs }) {
  const top = () => props.snapshot.entries.slice(0, 12);
  const samples = () => props.snapshot.entries.reduce((sum, entry) => sum + entry.count, 0);
  return (
    <Divided class="gap-2">
      <View class="flex-row items-center justify-between gap-2">
        <Text class="text-[13.5px] leading-[20px] font-semibold text-surface-foreground">{props.title}</Text>
        <View class="text-surface-muted-foreground">
          <Meta>{props.snapshot.startedAt ? formatDuration(props.snapshot.durationMs) : memoryDebugStrings.idle}</Meta>
        </View>
      </View>
      <Grid columns={3}>
        {[
          <MetricCard label={memoryDebugStrings.metrics} value={props.snapshot.entries.length} cards={props.cards} ids={props.ids} />,
          <MetricCard label={memoryDebugStrings.samples} value={samples()} cards={props.cards} ids={props.ids} />,
          <MetricCard
            label={memoryDebugStrings.lastUpdate}
            value={props.snapshot.lastUpdatedAt ? memoryDebugStrings.live : memoryDebugStrings.notAvailable}
            cards={props.cards}
            ids={props.ids}
          />,
        ]}
      </Grid>
      {top().length === 0 ? (
        <View class="rounded-[7px] bg-debug-empty-bg p-3 text-surface-muted-foreground">
          <Meta>{props.emptyLabel}</Meta>
        </View>
      ) : (
        <Scroll class="max-h-64" contentClass="gap-1 pe-2.5">
          {top().map((entry) => {
            const at = props.entries.next();
            return (
              <View testID={props.ids?.perfEntry?.(at)} class="rounded-[7px] border border-interactive-border bg-debug-entry-bg p-2">
                <View testID={props.ids?.perfMetric?.(at)} class="items-start text-surface-foreground">
                  <Meta class="font-medium">{entry.metric}</Meta>
                </View>
                <View class="mt-1 flex-row gap-2 text-surface-muted-foreground">
                  {[
                    memoryDebugStrings.countValue(entry.count),
                    memoryDebugStrings.avgValue(entry.avg),
                    memoryDebugStrings.maxValue(entry.max),
                    memoryDebugStrings.totalValue(entry.total),
                  ].map((text) => (
                    <View class="min-w-0 flex-1">
                      <Meta>{text}</Meta>
                    </View>
                  ))}
                </View>
              </View>
            );
          })}
        </Scroll>
      )}
    </Divided>
  );
}

function roleCounts(messages: DebugMessage[]) {
  let user = 0;
  let assistant = 0;
  for (const message of messages) {
    if (message.role === "user") user += 1;
    else if (message.role === "assistant") assistant += 1;
  }
  return { user, assistant, total: messages.length };
}

const STREAM_METRICS = {
  messageListRender: "ui.message_list.render",
  messageListRenderStreaming: "ui.message_list.render.streaming",
  chatMessageRender: "ui.chat_message.render",
  chatMessageRenderStreaming: "ui.chat_message.render.streaming",
  chatMessageRenderStaticDuringStream: "ui.chat_message.render.static_during_stream",
  chatMessageRenderStaticOutsideActiveTurnDuringStream: "ui.chat_message.render.static_outside_active_turn_during_stream",
};

export function MemoryDebugPanel(props: MemoryDebugPanelProps) {
  const tab = signal<DebugTab>(props.defaultTab ?? "memory");
  const copyState = signal<"idle" | "copied" | "error">("idle");
  let copyTimer: number | undefined;
  cleanup(() => clearTimeout(copyTimer));
  const limits = () => props.limits ?? MEMORY_LIMITS;
  const ids = props.testIDs;

  const totals = () => {
    let user = 0;
    let assistant = 0;
    let total = 0;
    for (const list of Object.values(props.messages)) {
      const counts = roleCounts(list);
      user += counts.user;
      assistant += counts.assistant;
      total += counts.total;
    }
    return { user, assistant, total };
  };

  const sessionStats = () =>
    props.sessions
      .map((session) => {
        const counts = roleCounts(props.messages[session.id] ?? []);
        const memory = props.sessionMemoryState[session.id];
        return {
          id: session.id,
          title: session.title || memoryDebugStrings.untitled,
          assistantMessageCount: counts.assistant,
          userMessageCount: counts.user,
          messageCount: counts.total,
          isStreaming: memory?.isStreaming ?? false,
          isZombie: memory?.isZombie ?? false,
          backgroundCount: memory?.backgroundMessageCount ?? 0,
          lastAccessed: memory?.lastAccessedAt ?? 0,
          isCurrent: session.id === props.currentSessionId,
        };
      })
      .sort((a, b) => b.lastAccessed - a.lastAccessed);

  const streamCount = (metric: string) => props.streamSnapshot.entries.find((entry) => entry.metric === metric)?.count ?? 0;

  const copyStreaming = async () => {
    let ok = false;
    try {
      ok = props.onCopyStreamingDebug
        ? await props.onCopyStreamingDebug()
        : (await Clipboard.writeText(
            JSON.stringify({ generatedAt: new Date().toISOString(), ui: props.streamSnapshot, vscode: props.vscodeStreamSnapshot }, null, 2),
          )) !== "failed";
    } catch {
      ok = false;
    }
    copyState.set(ok ? "copied" : "error");
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => copyState.set("idle"), COPY_STATE_MS);
  };

  const logState = () => {
    const state: MemoryDebugLogState = {
      sessions: props.sessions.map((session) => ({ id: session.id, title: session.title })),
      currentSessionId: props.currentSessionId,
      cachedSessions: Object.keys(props.messages),
      messageRoleCounts: totals(),
      sessionMessageRoleCounts: sessionStats().map((stat) => ({
        id: stat.id,
        title: stat.title,
        total: stat.messageCount,
        user: stat.userMessageCount,
        assistant: stat.assistantMessageCount,
      })),
      memoryStates: props.sessionMemoryState,
    };
    if (props.onLogState) props.onLogState(state);
    else console.log("[DebugPanel] Session store state:", state);
  };

  const iconButton = (part: string, icon: IconName, label: string, onPress: () => void) => (
    <Button testID={ids?.panel ? `${ids.panel}-${part}` : undefined} size="xs" variant="ghost" accessibilityLabel={label} onPress={onPress}>
      <Icon name={icon} class="size-4" />
    </Button>
  );

  const memoryTab = () => {
    const cards = counter();
    return (
      <View class="gap-3">
        <Grid columns={2}>
          {[
            <MetricCard tight label={memoryDebugStrings.totalMessages} value={totals().total} cards={cards} ids={ids} />,
            <MetricCard
              tight
              label={memoryDebugStrings.cachedSessions}
              value={`${Object.keys(props.messages).length} / ${limits().maxSessions}`}
              cards={cards}
              ids={ids}
            />,
            <MetricCard tight label={memoryDebugStrings.userMessages} value={totals().user} cards={cards} ids={ids} />,
            <MetricCard tight label={memoryDebugStrings.assistantMessages} value={totals().assistant} cards={cards} ids={ids} />,
          ]}
        </Grid>
        <Divided class="gap-1">
          {[
            [memoryDebugStrings.viewportWindow, memoryDebugStrings.messagesValue(limits().backgroundTrimLimit)],
            [memoryDebugStrings.zombieTimeout, memoryDebugStrings.minutesValue(limits().zombieTimeoutMs / 1000 / 60)],
            [memoryDebugStrings.githubTotalRequests, String(props.totalGitHubRequests)],
          ].map(([label, value]) => (
            <View class="flex-row justify-between gap-2">
              <Meta class="text-surface-muted-foreground">{label}</Meta>
              <Meta class="text-surface-foreground">{value}</Meta>
            </View>
          ))}
        </Divided>
        <Divided>
          <View class="mb-1 text-surface-foreground">
            <Meta class="font-semibold">{memoryDebugStrings.sessionsInMemory}</Meta>
          </View>
          <Scroll class="max-h-48" contentClass="gap-1 pe-2.5">
            {sessionStats().map((stat, at) => (
              <View
                testID={ids?.sessionRow?.(at)}
                class={`flex-row items-center justify-between rounded-[4px] p-1.5 ${stat.isCurrent ? "bg-debug-session-current-bg" : "bg-debug-session-bg"}`}
              >
                <View class="min-w-0 flex-1 flex-row items-center gap-2">
                  <View testID={ids?.sessionTitle?.(at)} class="min-w-0 shrink text-surface-foreground">
                    <Text class="truncate text-[12.5px] leading-[18px]" style={{ writingDirection: "auto" }}>
                      {stat.title}
                    </Text>
                  </View>
                  {stat.isStreaming ? <StreamingIcon /> : null}
                  {stat.isZombie ? <Meta class="text-status-warning">!</Meta> : null}
                </View>
                <View class="flex-row items-center gap-2">
                  <Meta class="font-mono text-surface-muted-foreground">{memoryDebugStrings.roleMsgsValue(stat.userMessageCount, stat.assistantMessageCount)}</Meta>
                  <Meta class="font-mono text-surface-foreground">{memoryDebugStrings.msgsValue(stat.messageCount)}</Meta>
                  {stat.backgroundCount > 0 ? <Meta class="text-status-info">{`+${stat.backgroundCount}`}</Meta> : null}
                </View>
              </View>
            ))}
          </Scroll>
        </Divided>
        <Divided class="flex-row gap-2">
          <View tooltip={<Bubble text={memoryDebugStrings.logCurrentState} />}>
            <Button testID={ids?.logState} size="sm" variant="outline" class="text-[12.5px] leading-[18px]" label={memoryDebugStrings.logState} onPress={logState} />
          </View>
        </Divided>
      </View>
    );
  };

  const streamingTab = () => {
    const cards = counter();
    const entries = counter();
    return (
      <View class="gap-3">
        <View
          testID={ids?.copyRow}
          class="flex-row items-center justify-between gap-2 rounded-[7px] border border-interactive-border px-3 py-2 text-surface-muted-foreground"
        >
          <View testID={ids?.copyHint} class="min-w-0 shrink">
            <Meta>
              {copyState() === "copied" ? memoryDebugStrings.copied : copyState() === "error" ? memoryDebugStrings.copyFailed : memoryDebugStrings.copyHint}
            </Meta>
          </View>
          <Button testID={ids?.copyJson} size="xs" variant="outline" label={memoryDebugStrings.copyJson} onPress={() => void copyStreaming()} />
        </View>
        <Grid columns={2}>
          {[
            <MetricCard label={memoryDebugStrings.uiMetrics} value={props.streamSnapshot.entries.length} cards={cards} ids={ids} />,
            <MetricCard label={memoryDebugStrings.vscodeMetrics} value={props.vscodeStreamSnapshot.entries.length} cards={cards} ids={ids} />,
            <MetricCard label={memoryDebugStrings.messageListRenders} value={streamCount(STREAM_METRICS.messageListRender)} cards={cards} ids={ids} />,
            <MetricCard
              label={memoryDebugStrings.messageListStreamRenders}
              value={streamCount(STREAM_METRICS.messageListRenderStreaming)}
              cards={cards}
              ids={ids}
            />,
            <MetricCard label={memoryDebugStrings.chatMessageRenders} value={streamCount(STREAM_METRICS.chatMessageRender)} cards={cards} ids={ids} />,
            <MetricCard
              label={memoryDebugStrings.chatMessageStreamRenders}
              value={streamCount(STREAM_METRICS.chatMessageRenderStreaming)}
              cards={cards}
              ids={ids}
            />,
            <MetricCard
              label={memoryDebugStrings.chatMessageStaticDuringStream}
              value={streamCount(STREAM_METRICS.chatMessageRenderStaticDuringStream)}
              cards={cards}
              ids={ids}
            />,
            <MetricCard
              label={memoryDebugStrings.chatMessageStaticOutsideActiveTurn}
              value={streamCount(STREAM_METRICS.chatMessageRenderStaticOutsideActiveTurnDuringStream)}
              cards={cards}
              ids={ids}
            />,
          ]}
        </Grid>
        <PerfSection
          title={memoryDebugStrings.uiStreamingMetrics}
          snapshot={props.streamSnapshot}
          emptyLabel={memoryDebugStrings.noUiSamples}
          cards={cards}
          entries={entries}
          ids={ids}
        />
        {props.vscodeStreamSnapshot.entries.length > 0 ? (
          <PerfSection
            title={memoryDebugStrings.vscodeBridgeMetrics}
            snapshot={props.vscodeStreamSnapshot}
            emptyLabel={memoryDebugStrings.noVscodeSamples}
            cards={cards}
            entries={entries}
            ids={ids}
          />
        ) : null}
      </View>
    );
  };

  const requestsTab = () => {
    const cards = counter();
    const snapshot = () => props.requestsSnapshot;
    const ageLines = () => [
      { label: "p50", current: snapshot().ageP50, samples: snapshot().p50Samples, color: token("status-success"), dotClass: "bg-status-success" },
      { label: "p90", current: snapshot().ageP90, samples: snapshot().p90Samples, color: token("status-info"), dotClass: "bg-status-info" },
      { label: "p99", current: snapshot().ageP99, samples: snapshot().p99Samples, color: token("status-warning"), dotClass: "bg-status-warning" },
      { label: "max", current: snapshot().ageMax, samples: snapshot().maxSamples, color: token("status-error"), dotClass: "bg-status-error" },
    ];
    const countMax = () => snapshot().samples.reduce((max, value) => Math.max(max, value), 0);
    const percentileMax = () => ageLines().reduce((max, line) => line.samples.reduce((inner, value) => Math.max(inner, value), max), 0);
    return (
      <View class="gap-3">
        <Grid columns={2}>
          {[
            <MetricCard tight label={memoryDebugStrings.totalRequests} value={`${snapshot().totalSettled} / ${snapshot().totalStarted}`} cards={cards} ids={ids} />,
            <MetricCard
              tight
              label={memoryDebugStrings.tracking}
              value={snapshot().startedAt ? formatDuration(snapshot().durationMs) : memoryDebugStrings.idle}
              cards={cards}
              ids={ids}
              valueID={false}
            />,
          ]}
        </Grid>
        {snapshot().samples.length === 0 ? (
          <View class="rounded-[7px] bg-debug-empty-bg p-3 text-surface-muted-foreground">
            <Meta>{memoryDebugStrings.noSamples}</Meta>
          </View>
        ) : (
          <View class="gap-1.5">
            <View class="flex-row items-center justify-between">
              <Meta class="text-surface-muted-foreground">{memoryDebugStrings.inFlight}</Meta>
              <View class="flex-row">
                <Meta class="font-medium text-surface-foreground">{String(snapshot().inFlight)}</Meta>
                <Meta class="text-surface-muted-foreground">{` · ${memoryDebugStrings.peak}\u00a0`}</Meta>
                <Meta class="font-medium text-surface-foreground">{String(snapshot().peak)}</Meta>
              </View>
            </View>
            <LineChart
              testID={ids?.chart?.(0)}
              series={() => [{ samples: snapshot().samples, color: token("status-info"), filled: token("debug-chart-fill") }]}
              peak={countMax()}
              windowSeconds={snapshot().windowSeconds}
              label={memoryDebugStrings.chartLabel(snapshot().peak)}
              maxLabel={`${countMax()}`}
            />
            <View class="flex-row items-center justify-between">
              <Meta class="text-surface-muted-foreground">{memoryDebugStrings.duration}</Meta>
              <Meta class="font-medium tabular-nums text-surface-foreground">{formatSeconds(snapshot().peakAgeMs)}</Meta>
            </View>
            <LineChart
              testID={ids?.chart?.(1)}
              series={() => ageLines().map((line) => ({ samples: line.samples, color: line.color }))}
              peak={percentileMax()}
              windowSeconds={snapshot().windowSeconds}
              label={memoryDebugStrings.percentileChartLabel}
              maxLabel={formatSeconds(percentileMax())}
            />
            <View class="flex-row flex-wrap items-center gap-x-3 gap-y-1">
              {ageLines().map((line) => (
                <View class="flex-row items-center gap-1">
                  <View class={`size-2 rounded-full ${line.dotClass}`} />
                  <Meta class="text-surface-muted-foreground">{line.label}</Meta>
                  <Meta class="font-medium tabular-nums text-surface-foreground">{formatSeconds(line.current)}</Meta>
                </View>
              ))}
            </View>
            <View class="flex-row items-center justify-between text-surface-muted-foreground">
              <Meta>{memoryDebugStrings.windowHint(snapshot().windowSeconds)}</Meta>
              <Meta>{memoryDebugStrings.now}</Meta>
            </View>
          </View>
        )}
      </View>
    );
  };

  return (
    <View
      testID={ids?.panel}
      class="absolute bottom-4 end-4 w-[448px] gap-6 rounded-xl border border-border bg-debug-panel-bg p-4 text-surface-elevated-foreground antialiased"
    >
      <View class="mb-3 flex-row items-center justify-between gap-2">
        <View class="flex-row items-center gap-2">
          <Icon name={TAB_ICON[tab()]} class="size-4 text-surface-foreground" />
          <View testID={ids?.title} role="header" class="text-surface-foreground">
            <Text class="text-[13.5px] leading-[20px] font-semibold">{memoryDebugStrings.title}</Text>
          </View>
        </View>
        <View class="flex-row items-center gap-1">
          {tab() === "streaming" ? (
            <>
              {iconButton("copy", "file-copy", memoryDebugStrings.copyStreaming, () => void copyStreaming())}
              {iconButton("reset", "refresh", memoryDebugStrings.resetStreaming, () => props.onResetStreamPerf?.())}
            </>
          ) : null}
          {tab() === "requests" ? iconButton("reset", "refresh", memoryDebugStrings.resetRequests, () => props.onResetRequests?.()) : null}
          {props.onClose ? (
            <Button size="icon" variant="ghost" class="size-6" accessibilityLabel={memoryDebugStrings.close} onPress={props.onClose}>
              <Icon name="close" class="size-4" />
            </Button>
          ) : null}
        </View>
      </View>
      <View testID={ids?.tabs} class="mb-3 flex-row gap-1 rounded-[7px] bg-debug-card-bg p-1">
        {(["memory", "streaming", "requests"] as const).map((name) => (
          <Button
            testID={ids?.tab?.(name)}
            size="sm"
            variant={tab() === name ? "secondary" : "ghost"}
            class="flex-1"
            label={memoryDebugStrings.tabs[name]}
            onPress={() => tab.set(name)}
          />
        ))}
      </View>
      {tab() === "memory" ? memoryTab() : tab() === "streaming" ? streamingTab() : requestsTab()}
    </View>
  );
}
