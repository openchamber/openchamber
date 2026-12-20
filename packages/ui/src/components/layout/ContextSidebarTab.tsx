import React from 'react';
import { defaultRangeExtractor, useVirtualizer } from '@tanstack/react-virtual';
import { shownRowsOf } from '@/lib/measure-shown-row';
import type { Message, Part } from '@/lib/opencode/model';
import { HighlightedCode } from '@/components/code/HighlightedCode';

import { Icon } from "@/components/icon/Icon";
import { useConfigStore } from '@/stores/useConfigStore';
import { useUIStore } from '@/stores/useUIStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { computeCacheHitRate, findLatestContextFill } from '@/stores/utils/tokenUtils';
import { useSession, useSessionMessageRecords } from '@/sync/sync-context';
import { cancelWhenLayoutSettled, isLayoutAnimating, runWhenLayoutSettled } from '@/lib/layoutAnimation';
import { copyTextToClipboard } from '@/lib/clipboard';
import { getCurrentIntlLocale, useI18n } from '@/lib/i18n';
import { formatMoney } from '@/lib/money';
import {
  derivePartsLabel,
  deriveUserSnippet,
  formatAssistantTokens,
  formatMessagePreviewTime,
} from './rawMessagePreview';
import type { TimeFormatPreference } from '@/stores/useUIStore';
import { formatDateTimeForPreference } from '@/lib/timeFormat';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { ContextPanelHeaderToolbar } from './contextPanelHeaderSlot';
import { useInContextPanelHeader } from './contextPanelHeaderSlotContext';
import { toolContentShellChars } from '@/lib/opencode/toolContentShells';
import { composeContextBreakdown, type ContextBuckets } from './contextBreakdown';
import { computeSessionTokenTotals } from '@/components/chat/work-status/contextUsage';

type SessionMessage = { info: Message; parts: Part[] };

type ProviderModelLike = {
  id?: string;
  name?: string;
  limit?: { context?: number };
};

type ProviderLike = {
  id?: string;
  name?: string;
  models?: ProviderModelLike[];
};

type TokenBreakdown = {
  input: number;
  output: number;
  reasoning: number;
  cacheRead: number;
  cacheWrite: number;
  total: number;
};

const EMPTY_BREAKDOWN: TokenBreakdown = {
  input: 0,
  output: 0,
  reasoning: 0,
  cacheRead: 0,
  cacheWrite: 0,
  total: 0,
};

const EMPTY_BUCKETS: ContextBuckets = {
  user: 0,
  assistant: 0,
  tool: 0,
  other: 0,
};

const toNonNegativeNumber = (value: unknown): number => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return 0;
  }
  return value;
};

const extractTokenBreakdown = (message: SessionMessage): TokenBreakdown => {
  const tokenCandidate = (message.info as { tokens?: unknown }).tokens;
  const source =
    tokenCandidate !== undefined
      ? tokenCandidate
      : (message.parts.find((part) => (part as { tokens?: unknown }).tokens !== undefined) as { tokens?: unknown } | undefined)?.tokens;

  if (typeof source === 'number') {
    return {
      ...EMPTY_BREAKDOWN,
      total: toNonNegativeNumber(source),
    };
  }

  if (!source || typeof source !== 'object') {
    return EMPTY_BREAKDOWN;
  }

  const breakdown = source as {
    total?: unknown;
    input?: unknown;
    output?: unknown;
    reasoning?: unknown;
    cache?: { read?: unknown; write?: unknown };
  };

  const input = toNonNegativeNumber(breakdown.input);
  const output = toNonNegativeNumber(breakdown.output);
  const reasoning = toNonNegativeNumber(breakdown.reasoning);
  const cacheRead = toNonNegativeNumber(breakdown.cache?.read);
  const cacheWrite = toNonNegativeNumber(breakdown.cache?.write);
  const reportedTotal = toNonNegativeNumber(breakdown.total);

  return {
    input,
    output,
    reasoning,
    cacheRead,
    cacheWrite,
    total: reportedTotal > 0 ? reportedTotal : input + output + reasoning + cacheRead + cacheWrite,
  };
};

const pickString = (...values: unknown[]): string => {
  for (const value of values) {
    if (typeof value === 'string' && value.trim().length > 0) {
      return value;
    }
  }
  return '';
};

const estimateTextLength = (value: unknown): number => {
  if (typeof value === 'string') {
    return value.length;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value).length;
  }
  if (Array.isArray(value)) {
    return value.reduce((sum, item) => sum + estimateTextLength(item), 0);
  }
  if (value && typeof value === 'object') {
    return Object.values(value as Record<string, unknown>).reduce<number>((sum, item) => sum + estimateTextLength(item), 0);
  }
  return 0;
};

const estimatePartChars = (part: Part, role: 'user' | 'assistant' | 'tool' | 'other'): ContextBuckets => {
  const partRecord = part as Record<string, unknown>;
  const type = typeof partRecord.type === 'string' ? partRecord.type : '';

  if (type === 'reasoning') {
    return {
      ...EMPTY_BUCKETS,
      assistant: estimateTextLength(partRecord.text) + estimateTextLength(partRecord.content),
    };
  }

  const directText = pickString(
    partRecord.text,
    partRecord.content,
    partRecord.value,
    (partRecord.source as { value?: unknown; text?: { value?: unknown } } | undefined)?.value,
    (partRecord.source as { value?: unknown; text?: { value?: unknown } } | undefined)?.text?.value,
  );

  if (type === 'tool' || role === 'tool') {
    const toolInputOutputLength =
      estimateTextLength(partRecord.input)
      + estimateTextLength(partRecord.output)
      + estimateTextLength(partRecord.error)
      + estimateTextLength((partRecord.call as { input?: unknown; output?: unknown; error?: unknown } | undefined)?.input)
      + estimateTextLength((partRecord.call as { input?: unknown; output?: unknown; error?: unknown } | undefined)?.output)
      + estimateTextLength((partRecord.call as { input?: unknown; output?: unknown; error?: unknown } | undefined)?.error);

    const toolPayloadLength =
      toolInputOutputLength
      + estimateTextLength(partRecord.raw)
      + Math.round(estimateTextLength(partRecord.metadata) * 0.25)
      + Math.round(estimateTextLength(partRecord.state) * 0.1)
      + Math.round((toolContentShellChars(part) ?? 0) * 0.1);

    return { user: 0, assistant: 0, tool: toolPayloadLength, other: 0 };
  }

  if (role === 'user') {
    return { user: directText.length, assistant: 0, tool: 0, other: 0 };
  }

  if (role === 'assistant') {
    return { user: 0, assistant: directText.length, tool: 0, other: 0 };
  }

  return { user: 0, assistant: 0, tool: 0, other: directText.length };
};

const addBuckets = (target: ContextBuckets, value: ContextBuckets): ContextBuckets => ({
  user: target.user + value.user,
  assistant: target.assistant + value.assistant,
  tool: target.tool + value.tool,
  other: target.other + value.other,
});

const deriveRoleBucket = (message: SessionMessage): 'user' | 'assistant' | 'tool' | 'other' => {
  if (message.info.role === 'user') return 'user';
  if (message.info.role === 'assistant') return 'assistant';
  return 'other';
};

const messageCharsCache = new WeakMap<SessionMessage, ContextBuckets>();

const messageChars = (message: SessionMessage): ContextBuckets => {
  const cached = messageCharsCache.get(message);
  if (cached) return cached;
  const role = deriveRoleBucket(message);
  let bucket = { ...EMPTY_BUCKETS };
  for (const part of message.parts) {
    bucket = addBuckets(bucket, estimatePartChars(part, role));
  }
  messageCharsCache.set(message, bucket);
  return bucket;
};

const computeContextBreakdown = (
  sessionMessages: SessionMessage[],
  systemPrompt: string,
): ContextBuckets => {
  if (sessionMessages.length === 0) {
    return { ...EMPTY_BUCKETS };
  }

  const totalChars = sessionMessages.reduce<ContextBuckets>(
    (acc, message) => addBuckets(acc, messageChars(message)),
    { ...EMPTY_BUCKETS },
  );

  totalChars.user += systemPrompt.length;

  return {
    user: Math.ceil(totalChars.user / 4),
    assistant: Math.ceil(totalChars.assistant / 4),
    tool: Math.ceil(totalChars.tool / 4),
    other: Math.ceil(totalChars.other / 4),
  };
};

const formatNumber = (value: number): string => value.toLocaleString(getCurrentIntlLocale());

const formatDateTime = (timestamp: number | null, timeFormatPreference: TimeFormatPreference): string => {
  if (!timestamp || !Number.isFinite(timestamp)) return '-';
  return formatDateTimeForPreference(timestamp, timeFormatPreference, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
};

const resolveProviderAndModel = (
  providers: ProviderLike[],
  providerID: string,
  modelID: string,
): { providerName: string; modelName: string; contextLimit: number | null } => {
  const provider = providers.find((entry) => entry.id === providerID);
  const model = provider?.models?.find((entry) => entry.id === modelID);

  return {
    providerName: provider?.name || providerID || '-',
    modelName: model?.name || modelID || '-',
    contextLimit: typeof model?.limit?.context === 'number' ? model.limit.context : null,
  };
};

type TokenFigures = {
  prompt: number;
  output: number;
  reasoning: number;
  cacheRead: number;
  cacheWrite: number;
  cacheHitPercent: number | null;
};

const TokenFiguresCard: React.FC<{ title: string; figures: TokenFigures | null }> = ({ title, figures }) => {
  const { t } = useI18n();
  const items = [
    { label: t('contextSidebar.tokens.input'), value: figures?.prompt ?? null, format: 'count' },
    { label: t('contextSidebar.tokens.output'), value: figures?.output ?? null, format: 'count' },
    { label: t('contextSidebar.tokens.reasoning'), value: figures?.reasoning ?? null, format: 'count' },
    { label: t('contextSidebar.tokens.cacheRead'), value: figures?.cacheRead ?? null, format: 'count' },
    { label: t('contextSidebar.tokens.cacheWrite'), value: figures?.cacheWrite ?? null, format: 'count' },
    { label: t('contextSidebar.tokens.cacheHit'), value: figures?.cacheHitPercent ?? null, format: 'percent' },
  ] as const;

  return (
    <div className="mb-5 rounded-lg bg-[var(--surface-elevated)]/70 px-4 py-3.5">
      <div className="typography-micro text-muted-foreground mb-2.5">{title}</div>
      <div className="grid grid-cols-3 gap-x-4 gap-y-2.5">
        {items.map((item) => (
          <div key={item.label}>
            <div className="typography-micro text-muted-foreground">{item.label}</div>
            <div className="mt-0.5 typography-ui-label tabular-nums text-foreground">
              {item.value === null
                ? '—'
                : item.format === 'percent'
                  ? `${item.value.toFixed(1)}%`
                  : formatNumber(item.value)}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

type RawMessageRowProps = {
  message: SessionMessage;
  isExpanded: boolean;
  isCopied: boolean;
  timeFormatPreference: TimeFormatPreference;
  onToggle: (messageId: string) => void;
  onCopy: (messageId: string, value: string) => void;
};

const RawMessageRow = React.memo(function RawMessageRow({
  message,
  isExpanded,
  isCopied,
  timeFormatPreference,
  onToggle,
  onCopy,
}: RawMessageRowProps) {
  const { t } = useI18n();
  const role = message.info.role;
  const isAssistant = role === 'assistant';
  const isUser = role === 'user';
  const messageCreatedAt = (message.info.time?.created ?? null) as number | null;
  const partsLabel = derivePartsLabel(message.parts);
  const tokens = isAssistant ? extractTokenBreakdown(message) : null;
  const userSnippet = isUser ? deriveUserSnippet(message.parts) : '';
  const previewTime = formatMessagePreviewTime(messageCreatedAt, timeFormatPreference);
  const assistantLeft = partsLabel || '—';
  const assistantMiddle = tokens
    ? formatAssistantTokens(tokens.input, tokens.output, formatNumber)
    : '';
  const otherLeft = role || 'unknown';
  const otherLabel = partsLabel ? `${otherLeft}: ${partsLabel}` : otherLeft;

  const jsonValue = isExpanded
    ? JSON.stringify({ info: message.info, parts: message.parts }, null, 2)
    : '';

  return (
    <div className="overflow-hidden rounded-lg bg-[var(--surface-elevated)]/70">
      <button
        type="button"
        className="w-full cursor-pointer px-3 py-1.5 text-start hover:bg-[var(--interactive-hover)]"
        aria-expanded={isExpanded}
        onClick={() => onToggle(message.info.id)}
      >
        <div
          className="grid items-center gap-x-2 whitespace-nowrap typography-micro"
          style={{ gridTemplateColumns: isAssistant ? 'minmax(0, 1fr) 7.5rem max-content' : 'minmax(0, 1fr) max-content' }}
        >
          {isUser ? (
            <span className="min-w-0 truncate text-muted-foreground">
              <span className="typography-ui-label text-foreground">user:</span>{' '}
              {userSnippet}
            </span>
          ) : (
            <>
              <span className="min-w-0 truncate text-muted-foreground">
                {isAssistant ? assistantLeft : otherLabel}
              </span>
              {isAssistant && (
                <span className="text-end text-muted-foreground tabular-nums">
                  {assistantMiddle}
                </span>
              )}
            </>
          )}
          <span className="text-end text-muted-foreground">{previewTime}</span>
        </div>
      </button>

      {isExpanded && (
        <div className="border-t border-[var(--surface-subtle)] p-0">
          <ScrollableOverlay outerClassName="max-h-[26rem] bg-[var(--surface-background)]" className="group relative" disableHorizontal>
            <div className="absolute top-1 inset-e-2 z-10 opacity-0 transition-opacity group-hover:opacity-100">
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    className="rounded p-1 text-muted-foreground transition-colors hover:bg-interactive-hover/60 hover:text-foreground"
                    onClick={(event) => {
                      event.stopPropagation();
                      onCopy(message.info.id, jsonValue);
                    }}
                    aria-label={isCopied ? t('contextSidebar.actions.copied') : t('contextSidebar.actions.copyJson')}
                  >
                    {isCopied ? <Icon name="check" className="size-3.5" /> : <Icon name="file-copy" className="size-3.5" />}
                  </button>
                </TooltipTrigger>
                <TooltipContent sideOffset={6}>{isCopied ? t('contextSidebar.actions.copied') : t('contextSidebar.actions.copyJson')}</TooltipContent>
              </Tooltip>
            </div>
            <HighlightedCode
              language="json"
              code={jsonValue}
              style={{
                margin: 0,
                padding: '0.75rem',
                background: 'transparent',
                fontSize: 'var(--text-micro)',
                lineHeight: '1.35',
              }}
              wrap
            />
          </ScrollableOverlay>
        </div>
      )}
    </div>
  );
});

type RawMessageListProps = Pick<RawMessageRowProps, 'timeFormatPreference' | 'onToggle' | 'onCopy'> & {
  scrollElement: HTMLElement | null;
  messages: SessionMessage[];
  expanded: Record<string, boolean>;
  copiedId: string | null;
};

function RawMessageList({ scrollElement, messages, expanded, copiedId, ...actions }: RawMessageListProps) {
  const [margin, setMargin] = React.useState(0);
  const [focused, setFocused] = React.useState<string | null>(null);
  const rows = React.useMemo(() => [...messages].reverse(), [messages]);
  const getItemKey = React.useCallback((index: number) => rows[index].info.id, [rows]);
  const pinned = React.useMemo(() => rows.flatMap(({ info }, index) => (
    expanded[info.id] || focused === info.id ? [index] : []
  )), [expanded, focused, rows]);
  const rangeExtractor = React.useCallback((range: Parameters<typeof defaultRangeExtractor>[0]) => {
    const indexes = defaultRangeExtractor(range);
    if (!pinned.length) return indexes;
    return [...new Set([...indexes, ...pinned])].sort((a, b) => a - b);
  }, [pinned]);
  const windowed = rows.length > 24;
  const measureList = React.useCallback((node: HTMLDivElement | null) => {
    const content = node?.parentElement?.parentElement;
    if (!node || !content || !scrollElement) return;
    const runUpdate = () => {
      if (!scrollElement.clientHeight) return;
      setMargin(node.getBoundingClientRect().top - scrollElement.getBoundingClientRect().top + scrollElement.scrollTop);
    };
    const update = () => {
      if (isLayoutAnimating()) {
        runWhenLayoutSettled(runUpdate);
        return;
      }
      runUpdate();
    };
    const observer = new ResizeObserver(update);
    observer.observe(content);
    observer.observe(scrollElement);
    update();
    return () => {
      cancelWhenLayoutSettled(runUpdate);
      observer.disconnect();
    };
  }, [scrollElement]);
  const virtualizer = useVirtualizer<HTMLElement, HTMLDivElement>({
    enabled: windowed && scrollElement !== null,
    count: rows.length,
    getScrollElement: () => scrollElement,
    getItemKey,
    ...shownRowsOf(34),
    scrollMargin: margin,
    overscan: 8,
    rangeExtractor,
  });
  const row = (message: SessionMessage) => (
    <RawMessageRow
      key={message.info.id}
      message={message}
      isExpanded={expanded[message.info.id] === true}
      isCopied={copiedId === message.info.id}
      {...actions}
    />
  );
  if (!windowed) return <div className="mt-2.5 space-y-1">{rows.map(row)}</div>;
  return (
    <div ref={measureList} className="relative mt-2.5 [overflow-anchor:none]" style={{ height: virtualizer.getTotalSize() }}>
      {virtualizer.getVirtualItems().map(({ index, start, key }) => (
        <div
          key={key}
          data-index={index}
          ref={expanded[rows[index].info.id] ? virtualizer.measureElement : undefined}
          className={cn('absolute inset-x-0 top-0', index < rows.length - 1 && 'pb-1')}
          style={{ transform: `translateY(${start - margin}px)` }}
          onFocus={() => setFocused(rows[index].info.id)}
          onBlur={() => setFocused(null)}
        >
          {row(rows[index])}
        </div>
      ))}
    </div>
  );
}

export const ContextPanelContent: React.FC<{ visible: boolean }> = ({ visible }) => {
  const { t } = useI18n();
  const inPanelHeader = useInContextPanelHeader();
  const timeFormatPreference = useUIStore((state) => state.timeFormatPreference);
  const [expandedRawMessages, setExpandedRawMessages] = React.useState<Record<string, boolean>>({});
  const [scrollElement, setScrollElement] = React.useState<HTMLElement | null>(null);
  const [copiedRawMessageId, setCopiedRawMessageId] = React.useState<string | null>(null);
  const copyResetTimeoutRef = React.useRef<number | null>(null);
  const currentSessionId = useSessionUIStore((state) => state.currentSessionId);
  const currentSessionDirectory = useSessionUIStore((state) => state.currentSessionDirectory);
  const currentSession = useSession(currentSessionId ?? '', currentSessionDirectory ?? undefined) ?? null;
  const sessionMessages = useSessionMessageRecords(
    currentSessionId ?? '',
    currentSessionDirectory ?? undefined,
    { enabled: visible },
  );
  const providers = useConfigStore((state) => state.providers);

  React.useEffect(() => {
    if (copyResetTimeoutRef.current !== null) {
      window.clearTimeout(copyResetTimeoutRef.current);
      copyResetTimeoutRef.current = null;
    }
    setExpandedRawMessages((prev) => (Object.keys(prev).length > 0 ? {} : prev));
    setCopiedRawMessageId(null);
  }, [currentSessionDirectory, currentSessionId]);

  React.useEffect(() => {
    return () => {
      if (copyResetTimeoutRef.current !== null) {
        window.clearTimeout(copyResetTimeoutRef.current);
        copyResetTimeoutRef.current = null;
      }
    };
  }, []);

  const handleToggleRawMessage = React.useCallback((messageId: string) => {
    setExpandedRawMessages((prev) => ({
      ...prev,
      [messageId]: !(prev[messageId] === true),
    }));
  }, []);

  const handleCopyRawMessage = React.useCallback(async (messageId: string, value: string) => {
    const result = await copyTextToClipboard(value);
    if (result.ok) {
      setCopiedRawMessageId(messageId);
      if (copyResetTimeoutRef.current !== null) {
        window.clearTimeout(copyResetTimeoutRef.current);
      }
      copyResetTimeoutRef.current = window.setTimeout(() => {
        setCopiedRawMessageId((prev) => (prev === messageId ? null : prev));
        copyResetTimeoutRef.current = null;
      }, 2000);
    } else {
      setCopiedRawMessageId(null);
    }
  }, []);

  const viewModel = React.useMemo(() => {
    const assistantMessages = sessionMessages.filter((entry) => entry.info.role === 'assistant');
    const userMessages = sessionMessages.filter((entry) => entry.info.role === 'user');

    const contextFill = findLatestContextFill(sessionMessages.map((entry) => entry.info));
    const contextMessage = contextFill ? sessionMessages[contextFill.index] ?? null : null;
    const isCompacted = contextFill?.state === 'compacted';

    const tokenBreakdown = contextMessage ? extractTokenBreakdown(contextMessage) : EMPTY_BREAKDOWN;

    const cacheHitRate = computeCacheHitRate({
      input: tokenBreakdown.input,
      cache: { read: tokenBreakdown.cacheRead, write: tokenBreakdown.cacheWrite },
    });

    const totalAssistantCost = Number.isFinite(currentSession?.cost)
      ? toNonNegativeNumber(currentSession?.cost)
      : assistantMessages.reduce((sum, message) => {
        const cost = toNonNegativeNumber((message.info as { cost?: unknown }).cost);
        return sum + cost;
      }, 0);

    const latestAssistantInfo = (contextMessage?.info ?? null) as (Message & { providerID?: string; modelID?: string }) | null;
    const providerModel = resolveProviderAndModel(
      providers as ProviderLike[],
      latestAssistantInfo?.providerID || '',
      latestAssistantInfo?.modelID || '',
    );

    const contextLimit = providerModel.contextLimit;
    const usagePercent = isCompacted
      ? null
      : contextLimit && contextLimit > 0
        ? Math.min(999, (tokenBreakdown.total / contextLimit) * 100)
        : 0;

    const systemMessage = [...sessionMessages].reverse().find((entry) => entry.info.role === 'system');
    const systemPrompt = systemMessage?.info.role === 'system' ? systemMessage.info.text : '';

    const computedBreakdown = computeContextBreakdown(sessionMessages, systemPrompt);

    const breakdown = composeContextBreakdown(computedBreakdown, { windowTokens: tokenBreakdown.total, compacted: isCompacted });

    const firstMessageTs = sessionMessages[0]?.info?.time?.created;
    const lastMessageTs = sessionMessages.length > 0
      ? sessionMessages[sessionMessages.length - 1]?.info?.time?.created
      : null;

    return {
      sessionTitle: currentSession?.title || t('contextSidebar.session.untitled'),
      sessionTotals: computeSessionTokenTotals(currentSession),
      messagesCount: sessionMessages.length,
      userMessagesCount: userMessages.length,
      assistantMessagesCount: assistantMessages.length,
      createdAt: (currentSession?.time?.created ?? firstMessageTs ?? null) as number | null,
      lastActivityAt: (lastMessageTs ?? currentSession?.time?.created ?? null) as number | null,
      providerModel,
      tokenBreakdown,
      usagePercent,
      cacheHitRate,
      totalAssistantCost,
      contextLimit,
      breakdown,
      breakdownTotal: breakdown.total,
    };
  }, [currentSession, providers, sessionMessages, t]);

  if (!currentSessionId) {
    return (
        <div className="flex h-full items-center justify-center p-6 text-center typography-ui-label text-muted-foreground">
        {t('contextSidebar.empty.openSession')}
      </div>
    );
  }

  const segments: Array<{ key: string; label: string; value: number; color: string }> = [
    { key: 'user', label: t('contextSidebar.breakdown.user'), value: viewModel.breakdown.user, color: 'var(--status-success)' },
    { key: 'assistant', label: t('contextSidebar.breakdown.assistant'), value: viewModel.breakdown.assistant, color: 'var(--primary-base)' },
    { key: 'tool', label: t('contextSidebar.breakdown.toolCalls'), value: viewModel.breakdown.tool, color: 'var(--status-warning)' },
    { key: 'other', label: t('contextSidebar.breakdown.other'), value: viewModel.breakdown.other, color: 'var(--surface-muted-foreground)' },
  ];

  return (
    <ScrollableOverlay ref={setScrollElement} outerClassName="h-full" className="bg-background">
      {inPanelHeader ? (
        <ContextPanelHeaderToolbar>
          <div className="flex min-w-0 flex-1 items-center ps-1.5 pe-1">
            <span dir="auto" className="truncate typography-ui-label text-foreground" title={viewModel.sessionTitle}>{viewModel.sessionTitle}</span>
          </div>
        </ContextPanelHeaderToolbar>
      ) : null}
      <div className="mx-auto w-full max-w-[52rem] px-5 py-6">

        <div className="mb-6">
          {inPanelHeader ? null : (
            <h2 dir="auto" className="typography-ui-header font-semibold text-foreground truncate oc-ui-start-align">{viewModel.sessionTitle}</h2>
          )}
          <div className={cn(!inPanelHeader && 'mt-1', 'flex flex-wrap items-center gap-x-2 gap-y-0.5 typography-micro text-muted-foreground')}>
            <span>{viewModel.providerModel.providerName} / {viewModel.providerModel.modelName}</span>
            {viewModel.createdAt && (
              <>
                <span>&middot;</span>
                <span>{formatDateTime(viewModel.createdAt, timeFormatPreference)}</span>
              </>
            )}
          </div>
        </div>

        <div className="mb-5 rounded-lg bg-[var(--surface-elevated)]/70 px-4 py-3.5">
          <div className="flex items-baseline justify-between">
            <span className="typography-micro text-muted-foreground">{t('contextSidebar.section.context')}</span>
            <span className="typography-micro tabular-nums text-muted-foreground">
              {viewModel.usagePercent === null ? '—' : formatNumber(viewModel.tokenBreakdown.total)}
              {viewModel.contextLimit ? ` / ${formatNumber(viewModel.contextLimit)}` : ''}
            </span>
          </div>
          <div className="mt-2.5 flex h-1 w-full overflow-hidden rounded-full bg-[var(--surface-subtle)]">
            {viewModel.usagePercent !== null && viewModel.usagePercent > 0 && (
              <div
                className="rounded-full transition-all duration-300"
                style={{
                  width: `${Math.max(0.5, viewModel.usagePercent)}%`,
                  backgroundColor: viewModel.usagePercent > 80 ? 'var(--status-warning)' : 'var(--primary-base)',
                }}
              />
            )}
          </div>
          <div className="mt-1.5 typography-micro font-medium tabular-nums text-foreground/80">
            {viewModel.usagePercent === null
              ? t('contextUsage.compacted.description')
              : t('contextSidebar.context.percentUsed', { percent: viewModel.usagePercent.toFixed(1) })}
          </div>
        </div>

        <div className="mb-5 grid grid-cols-2 gap-2">
          {([
            { label: t('contextSidebar.stats.messages'), value: formatNumber(viewModel.messagesCount) },
            { label: t('contextSidebar.stats.user'), value: formatNumber(viewModel.userMessagesCount) },
            { label: t('contextSidebar.stats.assistant'), value: formatNumber(viewModel.assistantMessagesCount) },
            { label: t('contextSidebar.stats.cost'), value: formatMoney(viewModel.totalAssistantCost) },
          ] as const).map((item) => (
            <div key={item.label} className="rounded-lg bg-[var(--surface-elevated)]/70 px-3 py-2.5">
              <div className="typography-micro text-muted-foreground">{item.label}</div>
              <div className="mt-0.5 typography-ui-label tabular-nums text-foreground">{item.value}</div>
            </div>
          ))}
        </div>

        <TokenFiguresCard
          title={t('contextSidebar.section.sessionTotals')}
          figures={viewModel.sessionTotals}
        />
        <TokenFiguresCard
          title={t('contextSidebar.section.lastAssistantMessage')}
          figures={{
            ...viewModel.tokenBreakdown,
            prompt: viewModel.tokenBreakdown.input + viewModel.tokenBreakdown.cacheRead + viewModel.tokenBreakdown.cacheWrite,
            cacheHitPercent: viewModel.cacheHitRate.hasInput ? viewModel.cacheHitRate.percent : null,
          }}
        />

        <div className="mb-6">
          <div className="flex h-1 w-full overflow-hidden rounded-full bg-[var(--surface-subtle)]">
            {segments.map((segment) => {
              if (segment.value <= 0 || viewModel.breakdownTotal <= 0) return null;
              return (
                <div
                  key={segment.key}
                  style={{
                    width: `${(segment.value / viewModel.breakdownTotal) * 100}%`,
                    backgroundColor: segment.color,
                  }}
                />
              );
            })}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
            {segments.map((segment) => {
              const pct = viewModel.breakdownTotal > 0 ? (segment.value / viewModel.breakdownTotal) * 100 : 0;
              return (
                <div key={segment.key} className="inline-flex items-center gap-1.5">
                  <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: segment.color }} />
                  <span className="typography-micro text-muted-foreground">
                    {segment.label} <span className="tabular-nums">{pct.toFixed(0)}%</span>
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div>
          <div className="typography-micro text-muted-foreground">{t('contextSidebar.section.rawMessages')}</div>
          <RawMessageList
            scrollElement={scrollElement}
            messages={sessionMessages}
            expanded={expandedRawMessages}
            copiedId={copiedRawMessageId}
            timeFormatPreference={timeFormatPreference}
            onToggle={handleToggleRawMessage}
            onCopy={handleCopyRawMessage}
          />
        </div>
      </div>
    </ScrollableOverlay>
  );
};
