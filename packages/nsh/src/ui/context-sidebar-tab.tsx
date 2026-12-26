import { cleanup, Clipboard, computed, effect, signal, Text, untracked, View } from "nsh";
import type { ViewRef } from "nsh";
import { z } from "zod";
import { computeSessionTokenTotals } from "@/components/chat/work-status/contextUsage";
import { composeContextBreakdown } from "@/components/layout/contextBreakdown";
import type { ContextBuckets } from "@/components/layout/contextBreakdown";
import type { JsonValue, Message, Part, Session } from "@/lib/opencode/model";
import { toolContentShellChars } from "@/lib/opencode/toolContentShells";
import { useConfigStore } from "@/stores/useConfigStore";
import { computeCacheHitRate, findLatestContextFill } from "@/stores/utils/tokenUtils";

import { currentIntlLocale, t } from "../lib/i18n";
import { NumberFormat } from "../lib/i18n/intl";
import { select } from "../state/bind";
import { cx } from "./class-names";
import { createSizeTransition } from "./motion/size-transition";
import { ContextPanelHeaderToolbar } from "./context-panel-header-slot";
import { HighlightedCode } from "./highlighted-code";
import { Icon } from "./icon";
import { ScrollableOverlay } from "./scrollable-overlay";
import { Tooltip } from "./tooltip";
import { TooltipPressable } from "./tooltip-hold";

type SessionMessage = { info: Message; parts: Part[] };

type TokenBreakdown = { input: number; output: number; reasoning: number; cacheRead: number; cacheWrite: number; total: number };

const EMPTY_BREAKDOWN: TokenBreakdown = { input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0, total: 0 };
const EMPTY_BUCKETS: ContextBuckets = { user: 0, assistant: 0, tool: 0, other: 0 };

const MICRO = "text-[12px] leading-[17px]";
const UI_LABEL = "text-[13.5px] leading-[20px]";
const CARD = "rounded-lg bg-surface-elevated/70";

const jsonRecord = z.record(z.string(), z.json());
const numberValue = z.number();
const stringValue = z.string();
const scalarValue = z.union([z.number(), z.boolean()]);
const jsonList = z.array(z.json());

const toJson = (value: Part | Message): JsonValue => JSON.parse(JSON.stringify(value));
const field = (value: JsonValue | undefined, key: string): JsonValue | undefined => jsonRecord.safeParse(value).data?.[key];

const toNonNegativeNumber = (value: JsonValue | undefined): number => {
  const parsed = numberValue.safeParse(value);
  return parsed.success && Number.isFinite(parsed.data) && parsed.data >= 0 ? parsed.data : 0;
};

const extractTokenBreakdown = (message: SessionMessage): TokenBreakdown => {
  const fromInfo = field(toJson(message.info), "tokens");
  const source = fromInfo !== undefined ? fromInfo : message.parts.map((part) => field(toJson(part), "tokens")).find((tokens) => tokens !== undefined);
  const total = numberValue.safeParse(source);
  if (total.success) return { ...EMPTY_BREAKDOWN, total: toNonNegativeNumber(total.data) };
  if (!jsonRecord.safeParse(source).success) return EMPTY_BREAKDOWN;
  const input = toNonNegativeNumber(field(source, "input"));
  const output = toNonNegativeNumber(field(source, "output"));
  const reasoning = toNonNegativeNumber(field(source, "reasoning"));
  const cacheRead = toNonNegativeNumber(field(field(source, "cache"), "read"));
  const cacheWrite = toNonNegativeNumber(field(field(source, "cache"), "write"));
  const reportedTotal = toNonNegativeNumber(field(source, "total"));
  return { input, output, reasoning, cacheRead, cacheWrite, total: reportedTotal > 0 ? reportedTotal : input + output + reasoning + cacheRead + cacheWrite };
};

const pickString = (...values: (JsonValue | undefined)[]): string => {
  for (const value of values) {
    const text = stringValue.safeParse(value);
    if (text.success && text.data.trim().length > 0) return text.data;
  }
  return "";
};

const estimateTextLength = (value: JsonValue | undefined): number => {
  const text = stringValue.safeParse(value);
  if (text.success) return text.data.length;
  const scalar = scalarValue.safeParse(value);
  if (scalar.success) return String(scalar.data).length;
  const list = jsonList.safeParse(value);
  if (list.success) return list.data.reduce<number>((sum, item) => sum + estimateTextLength(item), 0);
  const record = jsonRecord.safeParse(value);
  if (record.success) return Object.values(record.data).reduce<number>((sum, item) => sum + estimateTextLength(item), 0);
  return 0;
};

type RoleBucket = "user" | "assistant" | "tool" | "other";

const estimatePartChars = (part: Part, role: RoleBucket): ContextBuckets => {
  const record = toJson(part);
  const type = stringValue.safeParse(field(record, "type")).data ?? "";
  if (type === "reasoning") {
    return { ...EMPTY_BUCKETS, assistant: estimateTextLength(field(record, "text")) + estimateTextLength(field(record, "content")) };
  }
  const source = field(record, "source");
  const directText = pickString(field(record, "text"), field(record, "content"), field(record, "value"), field(source, "value"), field(field(source, "text"), "value"));
  if (type === "tool" || role === "tool") {
    const call = field(record, "call");
    const toolInputOutputLength =
      estimateTextLength(field(record, "input")) +
      estimateTextLength(field(record, "output")) +
      estimateTextLength(field(record, "error")) +
      estimateTextLength(field(call, "input")) +
      estimateTextLength(field(call, "output")) +
      estimateTextLength(field(call, "error"));
    const toolPayloadLength =
      toolInputOutputLength +
      estimateTextLength(field(record, "raw")) +
      Math.round(estimateTextLength(field(record, "metadata")) * 0.25) +
      Math.round(estimateTextLength(field(record, "state")) * 0.1) +
      Math.round((toolContentShellChars(part) ?? 0) * 0.1);
    return { user: 0, assistant: 0, tool: toolPayloadLength, other: 0 };
  }
  if (role === "user") return { user: directText.length, assistant: 0, tool: 0, other: 0 };
  if (role === "assistant") return { user: 0, assistant: directText.length, tool: 0, other: 0 };
  return { user: 0, assistant: 0, tool: 0, other: directText.length };
};

const addBuckets = (target: ContextBuckets, value: ContextBuckets): ContextBuckets => ({
  user: target.user + value.user,
  assistant: target.assistant + value.assistant,
  tool: target.tool + value.tool,
  other: target.other + value.other,
});

const roleBucket = (message: SessionMessage): RoleBucket =>
  message.info.role === "user" ? "user" : message.info.role === "assistant" ? "assistant" : "other";

const messageCharsCache = new WeakMap<SessionMessage, ContextBuckets>();

const messageChars = (message: SessionMessage): ContextBuckets => {
  const cached = messageCharsCache.get(message);
  if (cached) return cached;
  const role = roleBucket(message);
  const bucket = message.parts.reduce((sum, part) => addBuckets(sum, estimatePartChars(part, role)), { ...EMPTY_BUCKETS });
  messageCharsCache.set(message, bucket);
  return bucket;
};

const computeContextBreakdown = (messages: readonly SessionMessage[], systemPrompt: string): ContextBuckets => {
  if (messages.length === 0) return { ...EMPTY_BUCKETS };
  const total = messages.reduce<ContextBuckets>((sum, message) => addBuckets(sum, messageChars(message)), { ...EMPTY_BUCKETS });
  total.user += systemPrompt.length;
  return {
    user: Math.ceil(total.user / 4),
    assistant: Math.ceil(total.assistant / 4),
    tool: Math.ceil(total.tool / 4),
    other: Math.ceil(total.other / 4),
  };
};

const formatNumber = (value: number) => new NumberFormat(currentIntlLocale()).format(value);

const formatMoney = (value: number) => {
  const digits = Number.isFinite(value) && value > 0 && value < 0.01 ? 4 : 2;
  return new NumberFormat(currentIntlLocale(), { style: "currency", currency: "USD", minimumFractionDigits: digits, maximumFractionDigits: digits }).format(
    Number.isFinite(value) && value > 0 ? value : 0,
  );
};

type ProviderModelLike = { id?: string; name?: string; limit?: { context?: number } };
type ProviderLike = { id?: string; name?: string; models?: ProviderModelLike[] };

const resolveProviderAndModel = (providers: readonly ProviderLike[], providerID: string, modelID: string) => {
  const provider = providers.find((entry) => entry.id === providerID);
  const model = provider?.models?.find((entry) => entry.id === modelID);
  return {
    providerName: provider?.name || providerID || "-",
    modelName: model?.name || modelID || "-",
    contextLimit: model?.limit?.context ?? null,
  };
};

const countText = (value: number | null) => (value === null ? "—" : formatNumber(value));
const moneyText = (value: number | null) => (value === null ? "—" : formatMoney(value));

type TokenFigures = { prompt: number; output: number; reasoning: number; cacheRead: number; cacheWrite: number; cacheHitPercent: number | null };

function TokenFiguresCard(props: { title: string; figures: TokenFigures | null; testID?: string }) {
  const items = () => [
    { label: t("contextSidebar.tokens.input"), value: props.figures?.prompt ?? null, percent: false },
    { label: t("contextSidebar.tokens.output"), value: props.figures?.output ?? null, percent: false },
    { label: t("contextSidebar.tokens.reasoning"), value: props.figures?.reasoning ?? null, percent: false },
    { label: t("contextSidebar.tokens.cacheRead"), value: props.figures?.cacheRead ?? null, percent: false },
    { label: t("contextSidebar.tokens.cacheWrite"), value: props.figures?.cacheWrite ?? null, percent: false },
    { label: t("contextSidebar.tokens.cacheHit"), value: props.figures?.cacheHitPercent ?? null, percent: true },
  ];
  return (
    <View testID={props.testID} class={cx("mb-5 px-4 py-3.5", CARD)}>
      <Text class={cx("mb-2.5 text-muted-foreground", MICRO)}>{props.title}</Text>
      <View class="grid grid-cols-3 gap-x-4 gap-y-2.5">
        {items().map((item) => (
          <View>
            <Text class={cx("text-muted-foreground", MICRO)}>{item.label}</Text>
            <Text class={cx("mt-0.5 tabular-nums text-foreground", UI_LABEL)}>
              {item.value === null ? "—" : item.percent ? `${item.value.toFixed(1)}%` : formatNumber(item.value)}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

export type RawMessagePreview = {
  partsLabel: (parts: Part[]) => string;
  userSnippet: (parts: Part[]) => string;
  previewTime: (timestamp: number | null) => string;
};

type RawRow = {
  id: string;
  role: string;
  partsLabel: () => string;
  userSnippet: () => string;
  time: () => string;
  tokens: TokenBreakdown | null;
  json: () => string;
};

const rowCache = new WeakMap<SessionMessage, { preview: RawMessagePreview | undefined; row: RawRow }>();

const sessionMessageRow = (message: SessionMessage, preview: RawMessagePreview | undefined): RawRow => {
  const cached = rowCache.get(message);
  if (cached && cached.preview === preview) return cached.row;
  const row = makeMessageRow(message, preview);
  rowCache.set(message, { preview, row });
  return row;
};

const makeMessageRow = (message: SessionMessage, preview: RawMessagePreview | undefined): RawRow => ({
  id: message.info.id,
  role: message.info.role,
  partsLabel: () => preview?.partsLabel(message.parts) ?? "",
  userSnippet: () => preview?.userSnippet(message.parts) ?? "",
  time: () => preview?.previewTime(message.info.time?.created ?? null) ?? "",
  tokens: message.info.role === "assistant" ? extractTokenBreakdown(message) : null,
  json: () => JSON.stringify({ info: message.info, parts: message.parts }, null, 2),
});

function RawMessageRow(props: {
  row: RawRow;
  isExpanded: boolean;
  isCopied: boolean;
  onToggle: (messageId: string) => void;
  onCopy: (messageId: string, value: string) => void;
  testID?: string;
}) {
  const role = () => props.row.role;
  const isAssistant = () => role() === "assistant";
  const isUser = () => role() === "user";
  const partsLabel = () => props.row.partsLabel();
  const tokens = () => (isAssistant() ? props.row.tokens : null);
  const otherLabel = () => (partsLabel() ? `${role() || "unknown"}: ${partsLabel()}` : role() || "unknown");
  const json = () => (props.isExpanded ? props.row.json() : "");
  const copyLabel = () => (props.isCopied ? t("contextSidebar.actions.copied") : t("contextSidebar.actions.copyJson"));
  return (
    <View testID={props.testID} class={cx("overflow-hidden", CARD)}>
      <View
        testID={props.testID ? `${props.testID}-toggle` : undefined}
        role="button"
        accessibilityState={{ expanded: props.isExpanded }}
        onPress={() => props.onToggle(props.row.id)}
        class="w-full px-3 py-1.5 hover:bg-interactive-hover"
      >
        <View class={cx("flex-row items-center gap-x-2", MICRO)}>
          {isUser() ? (
            <Text class="min-w-0 flex-1 truncate text-muted-foreground">
              <Text class={cx("text-foreground", UI_LABEL)}>user:</Text>
              {` ${props.row.userSnippet()}`}
            </Text>
          ) : (
            <>
              <Text class="min-w-0 flex-1 truncate text-muted-foreground">{isAssistant() ? partsLabel() || "—" : otherLabel()}</Text>
              {isAssistant() ? (
                <Text class="w-[7.5rem] text-end tabular-nums text-muted-foreground">
                  {tokens() ? `${formatNumber(tokens()?.input ?? 0)} / ${formatNumber(tokens()?.output ?? 0)}` : ""}
                </Text>
              ) : null}
            </>
          )}
          <Text class="shrink-0 text-end text-muted-foreground">{props.row.time()}</Text>
        </View>
      </View>
      {props.isExpanded ? (
        <View class="border-t border-surface-subtle">
          <ScrollableOverlay outerClass="max-h-[26rem] bg-surface-background" class="group relative" disableHorizontal>
            <View class="absolute top-1 end-2 z-10 opacity-0 transition-opacity group-hover:opacity-100">
              <Tooltip sideOffset={6} content={copyLabel()}>
                <TooltipPressable
                  testID={props.testID ? `${props.testID}-copy` : undefined}
                  role="button"
                  accessibilityLabel={copyLabel()}
                  onPress={() => props.onCopy(props.row.id, json())}
                  class="rounded p-1 text-muted-foreground transition-colors hover:bg-interactive-hover/60 hover:text-foreground"
                >
                  <Icon name={props.isCopied ? "check" : "file-copy"} class="size-3.5" />
                </TooltipPressable>
              </Tooltip>
            </View>
            <HighlightedCode language="json" code={json()} wrap style={{ margin: 0, padding: 12 }} />
          </ScrollableOverlay>
        </View>
      ) : null}
    </View>
  );
}

export type ContextPanelContentProps = {
  currentSessionId?: string | null;
  sessions?: readonly Session[];
  sessionMessages?: readonly SessionMessage[] | null;
  inPanelHeader?: boolean;
  rawMessagePreview?: RawMessagePreview;
  formatDateTime?: (timestamp: number) => string;
  testID?: string;
};

export function ContextPanelContent(props: ContextPanelContentProps) {
  const expanded = signal<Readonly<Record<string, boolean>>>({});
  const copied = signal<string | null>(null);
  let copyReset: ReturnType<typeof setTimeout> | null = null;
  const providers = select(useConfigStore, (state) => state.providers);
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  const messages = () => props.sessionMessages ?? [];

  const clearReset = () => {
    if (copyReset !== null) clearTimeout(copyReset);
    copyReset = null;
  };
  cleanup(clearReset);

  let resetFor: string | null | undefined;
  effect(() => {
    const sessionId = props.currentSessionId;
    if (sessionId === resetFor) return;
    resetFor = sessionId;
    untracked(() => {
      clearReset();
      if (Object.keys(expanded()).length > 0) expanded.set({});
      copied.set(null);
    });
  });

  const toggle = (messageId: string) => {
    const current = untracked(expanded);
    expanded.set({ ...current, [messageId]: current[messageId] !== true });
  };

  const copy = async (messageId: string, value: string) => {
    const result = await Clipboard.writeText(value).catch(() => "failed" as const);
    if (result === "failed") {
      copied.set(null);
      return;
    }
    copied.set(messageId);
    clearReset();
    copyReset = setTimeout(() => {
      if (untracked(copied) === messageId) copied.set(null);
      copyReset = null;
    }, 2000);
  };

  const viewModel = computed(() => {
    const sessionMessages = messages();
    const known = props.sessionMessages !== null;
    const currentSession = props.currentSessionId ? (props.sessions ?? []).find((session) => session.id === props.currentSessionId) ?? null : null;
    const assistantMessages = sessionMessages.filter((entry) => entry.info.role === "assistant");
    const userMessages = sessionMessages.filter((entry) => entry.info.role === "user");
    const contextFill = findLatestContextFill(sessionMessages.map((entry) => entry.info));
    const contextMessage = contextFill ? sessionMessages[contextFill.index] ?? null : null;
    const isCompacted = contextFill?.state === "compacted";
    const tokenBreakdown = contextMessage ? extractTokenBreakdown(contextMessage) : EMPTY_BREAKDOWN;
    const cacheHitRate = computeCacheHitRate({ input: tokenBreakdown.input, cache: { read: tokenBreakdown.cacheRead, write: tokenBreakdown.cacheWrite } });
    const sessionCost = currentSession?.cost;
    const totalAssistantCost =
      sessionCost !== undefined && Number.isFinite(sessionCost)
        ? Math.max(0, sessionCost)
        : known ? assistantMessages.reduce((sum, message) => sum + (message.info.role === "assistant" ? Math.max(0, message.info.cost ?? 0) : 0), 0) : null;
    const info = contextMessage?.info;
    const providerModel = resolveProviderAndModel(
      providers(),
      info?.role === "assistant" ? info.providerID : known ? "" : currentSession?.model?.providerID ?? "",
      info?.role === "assistant" ? info.modelID : known ? "" : currentSession?.model?.id ?? "",
    );
    const contextLimit = providerModel.contextLimit;
    const usagePercent = isCompacted ? null : contextLimit && contextLimit > 0 ? Math.min(999, (tokenBreakdown.total / contextLimit) * 100) : 0;
    const systemMessage = [...sessionMessages].reverse().find((entry) => entry.info.role === "system");
    const systemPrompt = systemMessage?.info.role === "system" ? systemMessage.info.text : "";
    const breakdown = composeContextBreakdown(computeContextBreakdown(sessionMessages, systemPrompt), { windowTokens: tokenBreakdown.total, compacted: isCompacted });
    const firstMessageTs = sessionMessages[0]?.info.time?.created;
    const lastMessageTs = sessionMessages.length > 0 ? sessionMessages[sessionMessages.length - 1]?.info.time?.created : null;
    return {
      sessionTitle: currentSession?.title || t("contextSidebar.session.untitled"),
      sessionTotals: known ? computeSessionTokenTotals(currentSession) : null,
      messagesCount: known ? sessionMessages.length : null,
      userMessagesCount: known ? userMessages.length : null,
      assistantMessagesCount: known ? assistantMessages.length : null,
      createdAt: currentSession?.time?.created ?? firstMessageTs ?? null,
      lastActivityAt: lastMessageTs ?? currentSession?.time?.created ?? null,
      providerModel,
      tokenBreakdown,
      tokensKnown: known,
      usagePercent,
      cacheHitRate,
      totalAssistantCost,
      contextLimit,
      breakdown,
    };
  });

  const segments = () => {
    const model = viewModel();
    return [
      { key: "user", label: t("contextSidebar.breakdown.user"), value: model.breakdown.user, fill: "bg-status-success" },
      { key: "assistant", label: t("contextSidebar.breakdown.assistant"), value: model.breakdown.assistant, fill: "bg-primary-base" },
      { key: "tool", label: t("contextSidebar.breakdown.toolCalls"), value: model.breakdown.tool, fill: "bg-status-warning" },
      { key: "other", label: t("contextSidebar.breakdown.other"), value: model.breakdown.other, fill: "bg-surface-muted-foreground" },
    ];
  };

  const rawRows = (): RawRow[] => messages().map((message) => sessionMessageRow(message, props.rawMessagePreview)).reverse();

  const formatDateTime = (timestamp: number | null) =>
    !timestamp || !Number.isFinite(timestamp) ? "-" : (props.formatDateTime?.(timestamp) ?? "-");

  const contextShare = () => {
    const percent = viewModel().usagePercent ?? 0;
    return percent > 0 ? `${Math.max(0.5, percent)}%` as const : null;
  };
  const hasContextShare = computed(() => contextShare() !== null);
  let contextBar: ViewRef | null = null;
  createSizeTransition({ size: contextShare, view: () => contextBar, duration: 300 });

  return () => {
    if (!props.currentSessionId) {
      return (
        <View testID={props.testID} class="h-full items-center justify-center p-6">
          <Text class={cx("text-center text-muted-foreground", UI_LABEL)}>{t("contextSidebar.empty.openSession")}</Text>
        </View>
      );
    }
    const model = viewModel;
    return (
      <View testID={props.testID} class="h-full">
        <ScrollableOverlay outerClass="h-full" class="bg-background">
          {props.inPanelHeader ? (
            <ContextPanelHeaderToolbar>
              <View class="min-w-0 flex-1 flex-row items-center ps-1.5 pe-1">
                <Text accessibilityHint={model().sessionTitle} class={cx("truncate text-foreground", UI_LABEL)}>
                  {model().sessionTitle}
                </Text>
              </View>
            </ContextPanelHeaderToolbar>
          ) : null}
          <View class="w-full max-w-[52rem] self-center px-5 py-6">
            <View testID={part("header")} class="mb-6">
              {props.inPanelHeader ? null : (
                <Text role="header" class="truncate text-[15px] leading-[22px] font-semibold text-foreground">
                  {model().sessionTitle}
                </Text>
              )}
              <View class={cx(!props.inPanelHeader && "mt-1", "flex-row flex-wrap items-center gap-x-2 gap-y-0.5 text-muted-foreground", MICRO)}>
                <Text>{`${model().providerModel.providerName} / ${model().providerModel.modelName}`}</Text>
                {model().createdAt ? (
                  <>
                    <Text>·</Text>
                    <Text>{formatDateTime(model().createdAt)}</Text>
                  </>
                ) : null}
              </View>
            </View>

            <View testID={part("context")} class={cx("mb-5 px-4 py-3.5", CARD)}>
              <View class="flex-row items-baseline justify-between">
                <Text class={cx("text-muted-foreground", MICRO)}>{t("contextSidebar.section.context")}</Text>
                <Text class={cx("tabular-nums text-muted-foreground", MICRO)}>
                  {`${model().usagePercent === null || !model().tokensKnown ? "—" : formatNumber(model().tokenBreakdown.total)}${model().contextLimit ? ` / ${formatNumber(model().contextLimit ?? 0)}` : ""}`}
                </Text>
              </View>
              <View class="mt-2.5 h-1 w-full flex-row overflow-hidden rounded-full bg-surface-subtle">
                {hasContextShare() ? (
                  <View
                    ref={(node) => { contextBar = node; }}
                    testID={part("usage-fill")}
                    class={cx("rounded-full transition-colors duration-300", (model().usagePercent ?? 0) > 80 ? "bg-status-warning" : "bg-primary-base")}
                    style={{ width: contextShare() ?? 0 }}
                  />
                ) : null}
              </View>
              <Text class={cx("mt-1.5 font-medium tabular-nums text-foreground/80", MICRO)}>
                {!model().tokensKnown
                  ? "—"
                  : model().usagePercent === null
                  ? t("contextUsage.compacted.description")
                  : t("contextSidebar.context.percentUsed", { percent: (model().usagePercent ?? 0).toFixed(1) })}
              </Text>
            </View>

            <View testID={part("stats")} class="mb-5 flex-row flex-wrap gap-2">
              {[
                { label: t("contextSidebar.stats.messages"), value: countText(model().messagesCount) },
                { label: t("contextSidebar.stats.user"), value: countText(model().userMessagesCount) },
                { label: t("contextSidebar.stats.assistant"), value: countText(model().assistantMessagesCount) },
                { label: t("contextSidebar.stats.cost"), value: moneyText(model().totalAssistantCost) },
              ].map((item) => (
                <View class={cx("min-w-[45%] flex-1 px-3 py-2.5", CARD)}>
                  <Text class={cx("text-muted-foreground", MICRO)}>{item.label}</Text>
                  <Text class={cx("mt-0.5 tabular-nums text-foreground", UI_LABEL)}>{item.value}</Text>
                </View>
              ))}
            </View>

            <TokenFiguresCard testID={part("session-totals")} title={t("contextSidebar.section.sessionTotals")} figures={model().sessionTotals} />
            <TokenFiguresCard
              testID={part("last-reply")}
              title={t("contextSidebar.section.lastAssistantMessage")}
              figures={!model().tokensKnown ? null : {
                ...model().tokenBreakdown,
                prompt: model().tokenBreakdown.input + model().tokenBreakdown.cacheRead + model().tokenBreakdown.cacheWrite,
                cacheHitPercent: model().cacheHitRate.hasInput ? model().cacheHitRate.percent : null,
              }}
            />

            <View testID={part("breakdown")} class="mb-6">
              <View class="h-1 w-full flex-row overflow-hidden rounded-full bg-surface-subtle">
                {segments().map((segment) =>
                  segment.value <= 0 || model().breakdown.total <= 0 ? null : (
                    <View class={segment.fill} style={{ width: `${(segment.value / model().breakdown.total) * 100}%` }} />
                  ),
                )}
              </View>
              <View class="mt-2 flex-row flex-wrap items-center gap-x-4 gap-y-1">
                {segments().map((segment) => {
                  const pct = model().breakdown.total > 0 ? (segment.value / model().breakdown.total) * 100 : 0;
                  return (
                    <View class="flex-row items-center gap-1.5">
                      <View class={cx("h-1.5 w-1.5 rounded-full", segment.fill)} />
                      <Text class={cx("text-muted-foreground", MICRO)}>{`${segment.label} ${model().tokensKnown ? `${pct.toFixed(0)}%` : "—"}`}</Text>
                    </View>
                  );
                })}
              </View>
            </View>

            <View>
              <Text class={cx("text-muted-foreground", MICRO)}>{t("contextSidebar.section.rawMessages")}</Text>
              <View class="mt-2.5 gap-1">
                <Each of={rawRows()} key={(row) => row.id}>{(row) => (
                  <RawMessageRow
                    testID={part(`raw-${row().id}`)}
                    row={row()}
                    isExpanded={expanded()[row().id] === true}
                    isCopied={copied() === row().id}
                    onToggle={toggle}
                    onCopy={(id: string, value: string) => void copy(id, value)}
                  />
                )}</Each>
              </View>
            </View>
          </View>
        </ScrollableOverlay>
      </View>
    );
  };
}
