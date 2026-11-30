import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import {
  formatVexonBalance,
  formatVexonBalanceDelta,
  useVexonBillingStore,
} from '@/stores/useVexonBillingStore';
import { useShallow } from 'zustand/react/shallow';

const HeaderVexonBalanceComponent: React.FC<{ buttonClassName: string }> = ({ buttonClassName }) => {
  const {
    signedIn,
    balance,
    balanceUnit,
    balanceCurrency,
    lastTransaction,
    recentDeltas,
    streamStatus,
    isLoadingBalance,
    startRealtime,
    loadBalance,
    loadPricing,
  } = useVexonBillingStore(useShallow((state) => ({
    signedIn: state.signedIn,
    balance: state.balance,
    balanceUnit: state.balanceUnit,
    balanceCurrency: state.balanceCurrency,
    lastTransaction: state.lastTransaction,
    recentDeltas: state.recentDeltas,
    streamStatus: state.streamStatus,
    isLoadingBalance: state.isLoadingBalance,
    startRealtime: state.startRealtime,
    loadBalance: state.loadBalance,
    loadPricing: state.loadPricing,
  })));

  React.useEffect(() => startRealtime(), [startRealtime]);

  if (!signedIn || balance === null) {
    return null;
  }

  const formattedBalance = formatVexonBalance(balance, balanceUnit, balanceCurrency);
  const latestDelta = recentDeltas[recentDeltas.length - 1] ?? null;

  return (
    <div className="relative flex items-center" data-vexon-balance="true">
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={() => {
              void loadBalance();
              void loadPricing({ refresh: true });
            }}
            aria-label={`Vexon balance: ${formattedBalance}`}
            className={cn(
              buttonClassName,
              'w-auto gap-1.5 px-2 tabular-nums transition-colors',
              latestDelta && latestDelta.delta < 0 && 'text-[var(--status-error)]',
              latestDelta && latestDelta.delta > 0 && 'text-[var(--status-success)]',
            )}
          >
            <Icon
              name="money-dollar-circle"
              className={cn('size-3.5 shrink-0', isLoadingBalance && 'opacity-70')}
            />
            <span dir="ltr" className="typography-meta font-medium">
              {formattedBalance}
            </span>
            {streamStatus === 'live' ? (
              <span
                className="size-1.5 rounded-full bg-[var(--status-success)] shrink-0"
                aria-hidden="true"
              />
            ) : null}
          </button>
        </TooltipTrigger>
        <TooltipContent side="bottom">
          <div className="flex flex-col gap-0.5 text-xs">
            <div className="flex items-center justify-between gap-3">
              <span className="text-muted-foreground">Vexon balance</span>
              <span className="font-medium text-foreground tabular-nums">{formattedBalance}</span>
            </div>
            {lastTransaction ? (
              <div className="flex items-center justify-between gap-3">
                <span className="text-muted-foreground">Last change</span>
                <span
                  className={cn(
                    'tabular-nums font-medium',
                    lastTransaction.delta < 0 ? 'text-[var(--status-error)]' : 'text-[var(--status-success)]',
                  )}
                >
                  {formatVexonBalanceDelta(lastTransaction.delta, balanceUnit, balanceCurrency)}
                  {lastTransaction.model ? ` · ${lastTransaction.model}` : ''}
                </span>
              </div>
            ) : null}
            <span className="text-[11px] text-muted-foreground">
              {streamStatus === 'live' ? 'Realtime sync active' : 'Click to refresh balance & pricing'}
            </span>
          </div>
        </TooltipContent>
      </Tooltip>

      <div className="pointer-events-none absolute inset-e-0 top-full z-50 mt-1 flex flex-col items-end gap-1">
        {recentDeltas.map((event) => {
          const isDebit = event.delta < 0;
          return (
            <span
              key={event.id}
              data-vexon-balance-delta={event.delta}
              className={cn(
                'oc-vexon-credit-float whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold tabular-nums shadow-sm',
                isDebit
                  ? 'border-[var(--status-error)]/30 bg-[var(--status-error-background)] text-[var(--status-error)]'
                  : 'border-[var(--status-success)]/30 bg-[var(--status-success-background)] text-[var(--status-success)]',
              )}
            >
              {formatVexonBalanceDelta(event.delta, event.unit, event.currency)}
            </span>
          );
        })}
      </div>
    </div>
  );
};

export const HeaderVexonBalance = React.memo(HeaderVexonBalanceComponent);
