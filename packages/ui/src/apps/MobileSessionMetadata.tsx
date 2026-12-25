import React from 'react';

import { Icon } from '@/components/icon/Icon';
import type { IconName } from '@/components/icon/icons';
import { useBackLayerDismiss } from '@/hooks/useBackLayerDismiss';
import { preloadProviderLogos } from '@/hooks/useProviderLogo';
import { useTabletLayout } from '@/lib/device';
import { GuestMachine } from '@/lib/guests/GuestMachine';
import { useI18n } from '@/lib/i18n';
import { clampPercent, isExtensionQuotaProviderId, resolveUsageTone } from '@/lib/quota';
import { UsageProviderCards } from '@/components/usage/UsageProviderCards';
import { useUsageProviderGroups, type UsageProviderGroup } from '@/components/usage/usageGroups';
import { cn } from '@/lib/utils';
import { findLatestContextFill } from '@/stores/utils/tokenUtils';
import { useConfigStore } from '@/stores/useConfigStore';
import { useQuotaAutoRefresh, useQuotaDropdownProviderIds, useQuotaScope, useQuotaStore } from '@/stores/useQuotaStore';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { useUIStore, type TimeFormatPreference } from '@/stores/useUIStore';
import { useSelectionStore } from '@/sync/selection-store';
import { useSessionMessages } from '@/sync/sync-context';
import { useMobileChatInsets } from '@/lib/mobileChatInsets';
import { GlassRedrawGuard } from '@/components/ui/glass-redraw-guard';
import { MOBILE_HEADER_BUTTON_CLASS } from '@/components/ui/mobileHeader';
import { OverlayPortal } from '@/components/ui/overlay-portal';

const TABLET_METADATA_POPOVER_WIDTH = 380;

const getNumericLimit = (limit: unknown, key: 'context' | 'output'): number | undefined => {
  if (!limit || typeof limit !== 'object') return undefined;
  const value = (limit as Partial<Record<'context' | 'output', unknown>>)[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
};

const formatTokens = (value: number): string => {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
  return String(value);
};

type ContextDisplay =
  | { state: 'measured'; percentage: number; tokens: string; colorClass: string }
  | { state: 'compacted'; tokens: string }
  | { state: 'pending' }
  | null;

const UNKNOWN_VALUE = '\u2014';

const ContextProgressIcon: React.FC<{ percentage: number | null }> = ({ percentage }) => {
  const progressPct = clampPercent(percentage ?? 0) ?? 0;
  const tone = resolveUsageTone(percentage ?? 0);
  const progressColor = tone === 'critical'
    ? 'var(--status-error)'
    : tone === 'warn'
      ? 'var(--status-warning)'
      : 'var(--status-success)';
  const size = 18;
  const stroke = 3;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;

  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      className="size-[18px] -rotate-90"
      role="progressbar"
      aria-valuenow={percentage === null ? undefined : Math.round(progressPct)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke="var(--interactive-border)"
        strokeWidth={stroke}
      />
      {percentage === null ? null : (
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={progressColor}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - progressPct / 100)}
          className="transition-[stroke-dashoffset,stroke] duration-300"
        />
      )}
    </svg>
  );
};

const MetadataRow: React.FC<{
  icon?: IconName;
  iconNode?: React.ReactNode;
  label: string;
  children: React.ReactNode;
}> = ({ icon, iconNode, label, children }) => (
  <div className="flex min-w-0 items-center gap-3 rounded-xl px-2.5 py-2.5">
    <span className="flex size-5 shrink-0 items-center justify-center text-muted-foreground">
      {iconNode ?? (icon ? <Icon name={icon} className="size-[18px]" /> : null)}
    </span>
    <span className="shrink-0 typography-ui-label text-muted-foreground">{label}</span>
    <span className="min-w-0 flex-1 truncate text-end typography-ui-label font-medium text-foreground">
      {children}
    </span>
  </div>
);

const SessionMetadataOverlay: React.FC<{
  id: string;
  open: boolean;
  onClose: () => void;
  anchorRef: React.RefObject<HTMLElement | null>;
  contextDisplay: ContextDisplay;
  usageGroups: UsageProviderGroup[];
  usageDisplayMode: 'usage' | 'remaining';
  isUsageLoading: boolean;
  isUsageStale: boolean;
  timeFormatPreference: TimeFormatPreference;
}> = ({ id, open, onClose, anchorRef, contextDisplay, usageGroups, usageDisplayMode, isUsageLoading, isUsageStale, timeFormatPreference }) => {
  const { t } = useI18n();
  const panelRef = React.useRef<HTMLDivElement>(null);
  const [shouldRender, setShouldRender] = React.useState(open);
  const [isExiting, setIsExiting] = React.useState(false);
  const { enabled: isTabletLayout } = useTabletLayout();
  const chatInsets = useMobileChatInsets();
  const wrapperRef = React.useRef<HTMLDivElement>(null);
  useBackLayerDismiss(open, onClose);
  const [ipadGeometry, setIpadGeometry] = React.useState<{ left: number; width: number } | null>(null);

  React.useLayoutEffect(() => {
    if (!open || !isTabletLayout || !shouldRender) return;
    const compute = () => {
      const wrapper = wrapperRef.current;
      const anchorRect = anchorRef.current?.getBoundingClientRect();
      const wrapperRect = wrapper?.getBoundingClientRect();
      if (!anchorRect || !wrapper || !wrapperRect) {
        setIpadGeometry(null);
        return;
      }
      const wrapperStyle = window.getComputedStyle(wrapper);
      const insetLeft = Number.parseFloat(wrapperStyle.paddingLeft) || 0;
      const insetRight = Number.parseFloat(wrapperStyle.paddingRight) || 0;
      const boundsLeft = wrapperRect.left + insetLeft;
      const boundsWidth = Math.max(0, wrapperRect.width - insetLeft - insetRight);
      const width = Math.min(TABLET_METADATA_POPOVER_WIDTH, Math.max(0, boundsWidth - 16));
      const relativeLeft = anchorRect.left - boundsLeft;
      const left = Math.min(Math.max(relativeLeft, 8), Math.max(8, boundsWidth - width - 8));
      setIpadGeometry({ left: boundsLeft - wrapperRect.left + left, width });
    };
    compute();
    const wrapper = wrapperRef.current;
    if (typeof ResizeObserver === 'undefined' || !wrapper) return;
    const observer = new ResizeObserver(compute);
    observer.observe(wrapper);
    return () => observer.disconnect();
  }, [anchorRef, chatInsets.left, chatInsets.right, isTabletLayout, open, shouldRender]);

  const isPopover = isTabletLayout && ipadGeometry !== null;

  React.useEffect(() => {
    if (open) {
      setShouldRender(true);
      setIsExiting(false);
      return;
    }

    if (!shouldRender) return;
    setIsExiting(true);
    const timeoutId = window.setTimeout(() => {
      setShouldRender(false);
      setIsExiting(false);
    }, 140);
    return () => window.clearTimeout(timeoutId);
  }, [open, shouldRender]);

  React.useEffect(() => {
    if (!open) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [onClose, open]);

  React.useEffect(() => {
    if (!open) return;

    const closeIfOutside = (event: PointerEvent | WheelEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) {
        onClose();
        return;
      }
      if (panelRef.current?.contains(target) || anchorRef.current?.contains(target)) return;
      onClose();
    };

    document.addEventListener('pointerdown', closeIfOutside, true);
    document.addEventListener('wheel', closeIfOutside, true);
    return () => {
      document.removeEventListener('pointerdown', closeIfOutside, true);
      document.removeEventListener('wheel', closeIfOutside, true);
    };
  }, [anchorRef, onClose, open]);

  if (!shouldRender) return null;

  // external: https://drafts.fxtf.org/filter-effects-2/#BackdropRoot
  // The header's backdrop blur makes it a backdrop root; portaling lets this glass blur the chat behind it.
  return (
    <OverlayPortal>
      <div
        ref={wrapperRef}
        className="fixed inset-x-0 bottom-0 top-[calc(var(--oc-mobile-header-top,0px)+var(--oc-mobile-header-height))] z-30 pointer-events-none"
        style={{
          paddingLeft: `calc(${chatInsets.left}px + var(--oc-safe-area-left, 0px))`,
          paddingRight: `calc(${chatInsets.right}px + var(--oc-safe-area-right, 0px))`,
        }}
      >
        <div
          ref={panelRef}
          id={id}
          role="dialog"
          aria-label={t('mobile.header.openMetadataAria')}
          className={cn(
            'oc-glass-popover oc-glass-floating overflow-y-auto overscroll-contain rounded-xl p-2 will-change-transform',
            isPopover ? 'absolute origin-top-left' : 'mx-3 mt-2',
            isExiting ? 'pointer-events-none' : 'pointer-events-auto',
          )}
          style={{
            animation: `${isExiting ? 'session-metadata-out' : 'session-metadata-in'} ${isExiting ? 140 : 170}ms cubic-bezier(0.32, 0.72, 0, 1) forwards`,
            maxHeight: 'min(72dvh, calc(100dvh - var(--oc-mobile-header-top, 0px) - var(--oc-mobile-header-height) - 1rem))',
            ...(isPopover && ipadGeometry
              ? {
                  top: 8,
                  left: ipadGeometry.left,
                  width: ipadGeometry.width,
                }
              : null),
          }}
        >
          <GlassRedrawGuard />
          <div className="space-y-1">
            {contextDisplay ? (
              <MetadataRow
                iconNode={<ContextProgressIcon percentage={contextDisplay.state === 'measured' ? contextDisplay.percentage : null} />}
                label={t('mobile.header.metadata.context')}
              >
                {contextDisplay.state === 'pending' ? null : (
                  <span className="inline-flex items-baseline gap-1.5 tabular-nums">
                    {contextDisplay.state === 'measured'
                      ? <span className={cn('font-semibold', contextDisplay.colorClass)}>{contextDisplay.percentage.toFixed(1)}%</span>
                      : null}
                    <span className="text-muted-foreground">{contextDisplay.tokens}</span>
                  </span>
                )}
              </MetadataRow>
            ) : null}
            {contextDisplay?.state === 'compacted' ? (
              <p className="px-2.5 pb-1 typography-meta text-muted-foreground">{t('contextUsage.compacted.description')}</p>
            ) : null}
            {contextDisplay?.state === 'pending' ? (
              <p className="px-2.5 pb-1 typography-meta text-muted-foreground">{t('mobile.header.metadata.contextPending')}</p>
            ) : null}
            <MobileUsageLimits
              groups={usageGroups}
              displayMode={usageDisplayMode}
              isLoading={isUsageLoading}
              stale={isUsageStale}
              timeFormatPreference={timeFormatPreference}
            />
          </div>
        </div>
        <style>{`
          @keyframes session-metadata-in {
            from { opacity: 0; transform: translateY(-8px) scale(0.985); }
            to { opacity: 1; transform: translateY(0) scale(1); }
          }
          @keyframes session-metadata-out {
            from { opacity: 1; transform: translateY(0) scale(1); }
            to { opacity: 0; transform: translateY(-6px) scale(0.985); }
          }
          @media (prefers-reduced-motion: reduce) {
            @keyframes session-metadata-in { from { opacity: 0; } to { opacity: 1; } }
            @keyframes session-metadata-out { from { opacity: 1; } to { opacity: 0; } }
          }
        `}</style>
      </div>
    </OverlayPortal>
  );
};

const MobileUsageLimits: React.FC<{
  groups: UsageProviderGroup[];
  displayMode: 'usage' | 'remaining';
  isLoading: boolean;
  stale: boolean;
  timeFormatPreference: TimeFormatPreference;
}> = ({ groups, displayMode, isLoading, stale, timeFormatPreference }) => {
  const { t } = useI18n();
  const modeLabel = displayMode === 'remaining' ? t('header.services.remaining') : t('header.services.used');

  if (groups.length === 0) {
    if (!isLoading) return null;
    return (
      <div className="flex items-center justify-center gap-2 px-2.5 py-6 text-muted-foreground">
        <Icon name="loader-4" className="size-4 animate-spin" aria-hidden />
        <span className="typography-ui-label">{t('common.loading')}</span>
      </div>
    );
  }

  return (
    <div className="pt-2.5">
      <div className="flex min-w-0 items-center gap-3 px-2.5 pb-1.5">
        <span className="flex size-5 shrink-0 items-center justify-center text-muted-foreground">
          <Icon name="timer" className="size-[18px]" />
        </span>
        <span className="shrink-0 typography-ui-label text-muted-foreground">
          {t('mobile.header.metadata.usage')}
        </span>
        <span className="inline-flex min-w-0 flex-1 items-center justify-end gap-1.5 typography-ui-label text-muted-foreground">
          {isLoading ? <Icon name="refresh" className="size-3.5 animate-spin" /> : null}
          <span className="truncate">{stale ? t('header.services.lastKnown') : modeLabel}</span>
        </span>
      </div>

      <UsageProviderCards
        groups={groups}
        displayMode={displayMode}
        timeFormatPreference={timeFormatPreference}
      />
    </div>
  );
};

export const MobileSessionMetadataButton = React.memo(function MobileSessionMetadataButton({
  open,
  onOpenChange,
  currentSessionId,
  effectiveDirectory,
  isNewSessionDraftOpen,
}: {
  open: boolean;
  onOpenChange: (open: boolean | ((open: boolean) => boolean)) => void;
  currentSessionId: string | null;
  effectiveDirectory: string | null;
  isNewSessionDraftOpen: boolean;
}) {
  const { t } = useI18n();
  const metadataTriggerRef = React.useRef<HTMLButtonElement>(null);
  const dialogId = React.useId();
  const activeSessionMessages = useSessionMessages(currentSessionId ?? '', effectiveDirectory || undefined);
  const providers = useConfigStore((state) => state.providers);
  const currentProviderId = useConfigStore((state) => state.currentProviderId);
  const currentModelId = useConfigStore((state) => state.currentModelId);
  const getModelMetadata = useConfigStore((state) => state.getModelMetadata);
  useConfigStore((state) => state.modelsMetadata.size);
  const savedSessionModel = useSelectionStore(
    React.useCallback(
      (state) => (currentSessionId ? state.sessionModelSelections.get(currentSessionId) ?? null : null),
      [currentSessionId],
    ),
  );
  const quotaMachine = nodeIdOfLocation(effectiveDirectory);
  const isQuotaLoading = useQuotaScope(quotaMachine, (scope) => scope.isLoading);
  const isQuotaStale = useQuotaScope(quotaMachine, (scope) => scope.unavailable !== null);
  const quotaDisplayMode = useQuotaStore((state) => state.displayMode);
  const dropdownProviderIds = useQuotaDropdownProviderIds(quotaMachine);
  const timeFormatPreference = useUIStore((state) => state.timeFormatPreference);

  useQuotaAutoRefresh(open, false, quotaMachine);


  React.useEffect(() => {
    preloadProviderLogos(dropdownProviderIds.filter((id) => !isExtensionQuotaProviderId(id)));
  }, [dropdownProviderIds]);


  const latestMessageModel = React.useMemo(() => {
    for (let i = activeSessionMessages.length - 1; i >= 0; i -= 1) {
      const message = activeSessionMessages[i];
      if (message.role !== 'assistant') continue;
      const providerID = message.providerID.trim();
      const modelID = message.modelID.trim();
      if (providerID && modelID) return { providerID, modelID };
    }
    return null;
  }, [activeSessionMessages]);

  const modelRef = latestMessageModel
    ?? (savedSessionModel ? { providerID: savedSessionModel.providerId, modelID: savedSessionModel.modelId } : null)
    ?? (currentProviderId && currentModelId ? { providerID: currentProviderId, modelID: currentModelId } : null);
  const provider = modelRef ? providers.find((entry) => entry.id === modelRef.providerID) : undefined;
  const liveModel = provider?.models.find((model) => model.id === modelRef?.modelID);
  const metadata = modelRef ? getModelMetadata(modelRef.providerID, modelRef.modelID) : undefined;
  const contextLimit = getNumericLimit((liveModel as { limit?: unknown } | undefined)?.limit, 'context')
    ?? metadata?.limit?.context
    ?? 0;
  const contextFill = React.useMemo(() => findLatestContextFill(activeSessionMessages), [activeSessionMessages]);

  const contextDisplay = React.useMemo<ContextDisplay>(() => {
    if (contextLimit <= 0) return null;
    if (isNewSessionDraftOpen || !contextFill) return { state: 'pending' };
    if (contextFill.state === 'compacted') {
      return { state: 'compacted', tokens: `${UNKNOWN_VALUE}/${formatTokens(contextLimit)}` };
    }

    const percentage = Math.min((contextFill.totalTokens / contextLimit) * 100, 999);
    const colorClass = percentage >= 90
      ? 'text-[var(--status-error)]'
      : percentage >= 75
        ? 'text-[var(--status-warning)]'
        : 'text-[var(--status-success)]';
    return {
      state: 'measured',
      percentage,
      tokens: `${formatTokens(contextFill.totalTokens)}/${formatTokens(contextLimit)}`,
      colorClass,
    };
  }, [contextFill, contextLimit, isNewSessionDraftOpen]);

  const usageGroups = useUsageProviderGroups(quotaMachine);

  React.useEffect(() => {
    if (!open || usageGroups.length === 0) return;
    preloadProviderLogos(usageGroups.map((group) => group.providerId).filter((id) => !isExtensionQuotaProviderId(id)));
  }, [open, usageGroups]);

  return (
    <>
      <button
        ref={metadataTriggerRef}
        type="button"
        className={MOBILE_HEADER_BUTTON_CLASS}
        aria-label={t('mobile.header.openMetadataAria')}
        aria-expanded={open}
        onClick={() => onOpenChange((currentOpen) => !currentOpen)}
        style={{ touchAction: 'manipulation' }}
      >
        <ContextProgressIcon
          percentage={contextDisplay?.state === 'measured'
            ? contextDisplay.percentage
            : contextDisplay?.state === 'compacted' ? null : 0}
        />
      </button>
      {open ? <span className="absolute" aria-owns={dialogId} /> : null}
      <GuestMachine nodeId={quotaMachine}>
        <SessionMetadataOverlay
          id={dialogId}
          open={open}
          onClose={() => onOpenChange(false)}
          anchorRef={metadataTriggerRef}
          contextDisplay={contextDisplay}
          usageGroups={usageGroups}
          usageDisplayMode={quotaDisplayMode}
          isUsageLoading={isQuotaLoading}
          isUsageStale={isQuotaStale}
          timeFormatPreference={timeFormatPreference}
        />
      </GuestMachine>
    </>
  );
});
