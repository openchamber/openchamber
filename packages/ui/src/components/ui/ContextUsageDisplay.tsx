import React from 'react';
import { cn } from '@/lib/utils';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useI18n } from '@/lib/i18n';
import { formatMoney } from '@/lib/money';
import { clampPercent, resolveUsageTone } from '@/lib/quota';
import type { ContextUsageReading } from '@/components/ui/contextUsageReading';

interface ContextUsageDisplayProps {
  reading: ContextUsageReading;
  contextLimit: number;
  outputLimit?: number;
  cost?: number | null;
  className?: string;
  valueClassName?: string;
  percentIconClassName?: string;
}

const UNKNOWN_VALUE = '\u2014';

export const ContextUsageDisplay: React.FC<ContextUsageDisplayProps> = ({
  reading,
  contextLimit,
  outputLimit,
  cost = null,
  className,
  valueClassName,
  percentIconClassName,
}) => {
  const { t } = useI18n();
  const isMeasured = reading.state === 'measured';
  const percentage = isMeasured ? reading.percentage : 0;
  const colorPct = isMeasured ? reading.colorPercentage : 0;
  const progressPct = clampPercent(percentage) ?? 0;
  const progressTone = resolveUsageTone(colorPct);
  const progressColor = progressTone === 'critical'
    ? 'var(--status-error)'
    : progressTone === 'warn'
      ? 'var(--status-warning)'
      : 'var(--status-success)';

  const formatTokens = (tokens: number) => {
    if (tokens >= 1_000_000) {
      return `${(tokens / 1_000_000).toFixed(1)}M`;
    }
    if (tokens >= 1_000) {
      return `${(tokens / 1_000).toFixed(1)}K`;
    }
    return tokens.toFixed(1).replace(/\.0$/, '');
  };

  const circularProgressSize = 20;
  const circularProgressStroke = 3;
  const circularProgressRadius = (circularProgressSize - circularProgressStroke) / 2;
  const circularProgressCircumference = 2 * Math.PI * circularProgressRadius;
  const circularProgressOffset = circularProgressCircumference * (1 - progressPct / 100);

  const safeOutputLimit = typeof outputLimit === 'number' ? Math.max(outputLimit, 0) : 0;
  const normalizedCost = cost ?? 0;
  const hasCost = normalizedCost > 0 && Number.isFinite(normalizedCost);
  const percentLabel = isMeasured ? `${Math.min(percentage, 999).toFixed(1)}%` : UNKNOWN_VALUE;
  const tooltipLines = [
    isMeasured
      ? t('contextUsage.tooltip.usedTokens', { tokens: formatTokens(reading.totalTokens) })
      : t('contextUsage.compacted.description'),
    t('contextUsage.tooltip.contextLimit', { tokens: formatTokens(contextLimit) }),
    t('contextUsage.tooltip.outputLimit', { tokens: formatTokens(safeOutputLimit) }),
    ...(hasCost ? [t('contextUsage.tooltip.cost', { cost: formatMoney(normalizedCost) })] : []),
  ];

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div
          className={cn('app-region-no-drag flex items-center gap-1.5 select-none typography-meta text-muted-foreground', className)}
          aria-label={t('contextUsage.aria.label')}
        >
          <span className={cn('font-medium inline-flex items-center gap-1.5', valueClassName)}>
            <svg
              viewBox={`0 0 ${circularProgressSize} ${circularProgressSize}`}
              className={cn('h-3.5 w-3.5 -rotate-90', percentIconClassName)}
              role="progressbar"
              aria-valuenow={isMeasured ? Math.round(progressPct) : undefined}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <circle
                cx={circularProgressSize / 2}
                cy={circularProgressSize / 2}
                r={circularProgressRadius}
                fill="none"
                stroke="var(--interactive-border)"
                strokeWidth={circularProgressStroke}
              />
              {isMeasured ? (
                <circle
                  cx={circularProgressSize / 2}
                  cy={circularProgressSize / 2}
                  r={circularProgressRadius}
                  fill="none"
                  stroke={progressColor}
                  strokeWidth={circularProgressStroke}
                  strokeLinecap="round"
                  strokeDasharray={circularProgressCircumference}
                  strokeDashoffset={circularProgressOffset}
                  className="transition-[stroke-dashoffset,stroke] duration-300"
                />
              ) : null}
            </svg>
            <span className="text-foreground">{percentLabel}</span>
          </span>
        </div>
      </TooltipTrigger>
      <TooltipContent>
        <div className="space-y-0.5">
          {tooltipLines.map((line) => (
            <p key={line} className="typography-micro leading-tight">
              {line}
            </p>
          ))}
        </div>
      </TooltipContent>
    </Tooltip>
  );
};
