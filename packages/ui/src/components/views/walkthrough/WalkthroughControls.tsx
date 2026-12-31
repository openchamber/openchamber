import { Fragment, useCallback, useState } from 'react';
import { Icon } from '@/components/icon/Icon';
import type { IconName } from '@/components/icon/icons';
import { toast } from '@/components/ui';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { dropdownTriggerVariants } from '@/components/ui/dropdown-trigger';
import { Spinner } from '@/components/ui/spinner';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { ModelSelector } from '@/components/sections/agents/ModelSelector';
import { saveFile } from '@/components/chat/message/parts/saveFile';
import { type I18nKey, type Locale, useI18n } from '@/lib/i18n';
import { requestOpenCodeTrust } from '@/lib/opencodeTrust';
import { type WalkthroughExportFormat, walkthroughExportFile } from '@/lib/walkthrough/export';
import type { WalkthroughView } from '@/lib/walkthrough/model';
import { cn } from '@/lib/utils';
import type { WalkthroughReviewView } from './fullyOutdatedView';
import type { WalkthroughReview } from './useWalkthroughReview';
import { useWalkthroughBlockedText } from './useWalkthroughBlockedText';
import { MENU_GROUP_LABEL_CLASS, openWalkthroughGuide } from './walkthroughAction';

const OVER_SHEET_POSITIONER_CLASS = 'z-[70]';

type ControlSize = 'default' | 'mobile';

const STRIP_CLASS = 'shrink-0 rounded-none py-2';

export const WalkthroughLanguagePicker = ({
  review,
  size = 'default',
  className,
}: {
  review: WalkthroughReview;
  size?: ControlSize;
  className?: string;
}) => {
  const { t, locales, label } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger asChild>
          <span className={cn('inline-flex min-w-0', className)}>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className={cn(dropdownTriggerVariants({ size }), 'w-full min-w-0')}
                aria-label={t('walkthrough.language.selectorAria')}
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <Icon name="global" className="shrink-0" />
                  <span className="walkthrough-header__label truncate">{label(review.activeLanguage)}</span>
                </span>
                <Icon name="arrow-down-s" className="walkthrough-header__label" />
              </button>
            </DropdownMenuTrigger>
          </span>
        </TooltipTrigger>
        <TooltipContent side="bottom" sideOffset={6}>{t('walkthrough.language.selectorAria')}</TooltipContent>
      </Tooltip>
      <DropdownMenuContent
        align="end"
        className="max-h-[min(20rem,var(--available-height))] w-48 overflow-y-auto"
        positionerClassName={size === 'mobile' ? OVER_SHEET_POSITIONER_CLASS : undefined}
      >
        <DropdownMenuLabel className={MENU_GROUP_LABEL_CLASS}>
          {t('walkthrough.language.menuLabel')}
        </DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={review.activeLanguage}
          onValueChange={(value) => {
            setOpen(false);
            review.selectLanguage(value);
          }}
        >
          {locales.map((value: Locale) => (
            <DropdownMenuRadioItem key={value} value={value}>
              {label(value)}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

export const WalkthroughModelPicker = ({ review, className, fieldTrigger }: { review: WalkthroughReview; className?: string; fieldTrigger?: boolean }) => {
  const { t } = useI18n();
  return (
    <ModelSelector
      providerId={review.activeProviderId ?? ''}
      fieldTrigger={fieldTrigger}
      modelId={review.activeModelId}
      onChange={review.selectModel}
      allowedProviderIds={review.modelProviders ?? []}
      isModelAllowed={review.isStructuredOutputCapable}
      tooltipsEnabled={false}
      dropdownPortalToBody
      className={className}
      triggerTooltip={t('contextTooltips.panel.chooseWalkthroughModel')}
    />
  );
};

export const WalkthroughGenerateButton = ({
  review,
  hasView,
  size = 'sm',
  variant = 'outline',
  className,
  labelClassName,
  onActed,
}: {
  review: WalkthroughReview;
  hasView: boolean;
  size?: 'sm' | 'default' | 'lg';
  variant?: 'default' | 'outline';
  className?: string;
  labelClassName?: string;
  onActed?: () => void;
}) => {
  const { t } = useI18n();
  const generating = review.isGenerating;
  const idleText = hasView ? t('walkthrough.action.regenerate') : t('walkthrough.action.generate');
  const cancelText = t('walkthrough.action.cancel');
  const tooltip = generating
    ? t('contextTooltips.walkthrough.stop')
    : hasView ? t('contextTooltips.walkthrough.regenerate') : t('contextTooltips.walkthrough.generate');
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className={cn('inline-flex', className)}>
          <Button
            type="button"
            variant={generating ? 'outline' : variant}
            size={size}
            className="w-full"
            disabled={!generating && review.generateDisabled}
            aria-label={generating ? cancelText : idleText}
            onClick={() => {
              if (generating) review.cancel();
              else review.handleGenerate(hasView);
              onActed?.();
            }}
          >
            <Icon name={generating ? 'stop' : hasView ? 'refresh' : 'route'} className="size-3.5" />
            <span className={labelClassName}>{generating ? cancelText : idleText}</span>
          </Button>
        </span>
      </TooltipTrigger>
      <TooltipContent side="bottom" sideOffset={6}>{tooltip}</TooltipContent>
    </Tooltip>
  );
};

export const WalkthroughStepMenu = ({
  review,
  view,
  size = 'default',
}: {
  review: WalkthroughReview;
  view: WalkthroughView;
  size?: ControlSize;
}) => {
  const { t } = useI18n();
  if (view.stops.length === 0) return null;
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="inline-flex shrink-0">
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className={cn(dropdownTriggerVariants({ size }), 'shrink-0 tabular-nums')}
                aria-label={t('walkthrough.toc.jumpAria')}
              >
                <span dir="ltr">{`${review.activeStopPosition} / ${view.stops.length}`}</span>
                <Icon name="arrow-down-s" />
              </button>
            </DropdownMenuTrigger>
          </span>
        </TooltipTrigger>
        <TooltipContent side="bottom" sideOffset={6}>{t('walkthrough.toc.jumpAria')}</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" className="max-h-[min(24rem,var(--available-height))] w-72 max-w-[calc(100vw-2rem)] overflow-y-auto">
        <DropdownMenuRadioGroup value={review.activeStopId ?? ''} onValueChange={review.handleSelectStop}>
          {view.chapters.map(({ chapter, stops }, index) => (
            <Fragment key={chapter.id}>
              {index > 0 && <DropdownMenuSeparator />}
              <DropdownMenuLabel className={MENU_GROUP_LABEL_CLASS}>
                <span className="block truncate">{chapter.title}</span>
              </DropdownMenuLabel>
              {stops.map((stopView) => (
                <DropdownMenuRadioItem key={stopView.stop.id} value={stopView.stop.id}>
                  <span className="w-5 shrink-0 tabular-nums text-muted-foreground">{stopView.position}</span>
                  <span className="min-w-0 truncate">{stopView.stop.title}</span>
                </DropdownMenuRadioItem>
              ))}
            </Fragment>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

const WalkthroughRegenerateBlockedBanner = ({ blocked, onRetry }: { blocked: NonNullable<WalkthroughReview['regenerateBlocked']>; onRetry: () => void }) => {
  const { t } = useI18n();
  const text = useWalkthroughBlockedText(blocked);
  const handleTrustReview = useCallback(async () => {
    if (!blocked.directory) return;
    if (await requestOpenCodeTrust(blocked.directory, { deliberate: true })) onRetry();
  }, [blocked.directory, onRetry]);
  return (
    <Banner
      tone="warning"
      className={STRIP_CLASS}
      title={text.title}
      action={blocked.reason === 'trust-required' && blocked.directory ? (
        <Button type="button" variant="outline" size="xs" onClick={() => void handleTrustReview()}>
          {t('chat.trustPaused.action')}
        </Button>
      ) : undefined}
    >
      {text.description}
    </Banner>
  );
};

type BannerReview = Pick<WalkthroughReview,
  'entry' | 'isGenerating' | 'languageMissing' | 'modelMissing' | 'generateDisabled' | 'handleGenerate' | 'activeLanguage'
  | 'shownLocale' | 'activeModelId' | 'regenerateBlocked' | 'retry' | 'errorMessage'>;

export const WalkthroughBanners = ({ review, view }: { review: BannerReview; view: WalkthroughReviewView | null }) => {
  const { t, label } = useI18n();
  const { entry } = review;
  const fullyOutdated = Boolean(view?.isFullyOutdated) && !review.isGenerating;
  return (
    <>
      {review.isGenerating && view && (
        <div role="status" className="flex shrink-0 items-center gap-2.5 bg-[color-mix(in_srgb,var(--status-info)_8%,transparent)] px-3 py-2 forced-colors:border">
          <Spinner className="size-4 shrink-0 text-[var(--status-info)]" />
          <span className="typography-meta min-w-0 text-foreground">
            {entry.stage === 'collecting'
              ? t('walkthrough.stage.collecting')
              : entry.stage === 'assembling'
                ? t('walkthrough.stage.assembling')
                : t('walkthrough.stage.asking')}
          </span>
        </div>
      )}

      {fullyOutdated && view && (
        <Banner tone="warning" className={STRIP_CLASS} title={t('walkthrough.outdated.title')}>
          {t('walkthrough.outdated.description', { count: view.staleStopCount })}
        </Banner>
      )}

      {!fullyOutdated && (review.languageMissing || review.modelMissing) && (
        <Banner
          tone="info"
          className={STRIP_CLASS}
          action={(
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex">
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    disabled={review.generateDisabled}
                    onClick={() => review.handleGenerate(false)}
                  >
                    {t('walkthrough.action.generate')}
                  </Button>
                </span>
              </TooltipTrigger>
              <TooltipContent sideOffset={6}>{t('contextTooltips.walkthrough.generateRequested')}</TooltipContent>
            </Tooltip>
          )}
        >
          {review.languageMissing && review.modelMissing
            ? t('walkthrough.missing.languageAndModel')
            : review.languageMissing
              ? t('walkthrough.missing.language', {
                requested: label(review.activeLanguage),
                shown: label(review.shownLocale as Locale),
              })
              : t('walkthrough.missing.model', { model: review.activeModelId })}
        </Banner>
      )}

      {!fullyOutdated && review.regenerateBlocked && <WalkthroughRegenerateBlockedBanner blocked={review.regenerateBlocked} onRetry={review.retry} />}

      {!fullyOutdated && view?.isStale && !review.isGenerating && (
        <Banner
          tone="warning"
          className={STRIP_CLASS}
          action={review.generateDisabled ? undefined : (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button type="button" variant="outline" size="xs" onClick={() => review.handleGenerate(true)}>
                  {t('walkthrough.action.regenerate')}
                </Button>
              </TooltipTrigger>
              <TooltipContent sideOffset={6}>{t('contextTooltips.walkthrough.regenerateStale')}</TooltipContent>
            </Tooltip>
          )}
        >
          {t('walkthrough.stale.banner', { count: view.staleStopCount })}
        </Banner>
      )}

      {review.errorMessage && (
        <Banner tone="error" className={STRIP_CLASS}>
          <span className="line-clamp-2" title={review.errorMessage}>{review.errorMessage}</span>
        </Banner>
      )}
    </>
  );
};

export const WalkthroughEmptyState = ({ review, size = 'default' }: { review: WalkthroughReview; size?: ControlSize }) => {
  const { t } = useI18n();
  if (review.entry.status === 'loading') {
    return (
      <div className="flex flex-1 items-center justify-center p-8">
        <Spinner className="size-5 text-muted-foreground" />
      </div>
    );
  }
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
      <Icon name="route" className="size-6 text-muted-foreground" />
      <h3 className="typography-ui-label font-semibold text-foreground">{t('walkthrough.empty.title')}</h3>
      <p className="typography-meta max-w-md text-muted-foreground">{t('walkthrough.empty.description')}</p>
      <div className={cn('flex max-w-full items-center gap-2 pt-1', size === 'mobile' ? 'w-full max-w-xs' : 'flex-wrap justify-center')}>
        <WalkthroughModelPicker review={review} className={size === 'mobile' ? 'min-w-0 flex-1' : 'max-w-48'} />
        <WalkthroughLanguagePicker review={review} size={size} className={size === 'mobile' ? 'min-w-0 flex-1' : 'max-w-40'} />
      </div>
      <WalkthroughGenerateButton review={review} hasView={false} variant="default" size={size === 'mobile' ? 'default' : 'sm'} />
      {size === 'mobile' ? (
        <Button type="button" variant="ghost" size="sm" onClick={() => openWalkthroughGuide()}>
          <Icon name="question" className="size-4" />
          {t('walkthrough.help.guide')}
        </Button>
      ) : null}
    </div>
  );
};

const EXPORT_CHOICES = [
  { format: 'markdown', icon: 'file-text', labelKey: 'walkthrough.export.markdown' },
  { format: 'html', icon: 'file-code', labelKey: 'walkthrough.export.html' },
] as const satisfies ReadonlyArray<{ format: WalkthroughExportFormat; icon: IconName; labelKey: I18nKey }>;

type ExportableReview = Pick<WalkthroughReview, 'view' | 'blocked' | 'showStages'> & {
  entry: Pick<WalkthroughReview['entry'], 'result'>;
};

const useWalkthroughExport = (review: ExportableReview) => {
  const { t } = useI18n();
  const result = review.view && !review.blocked && !review.showStages ? review.entry.result : null;
  if (!result) return null;
  const fullyOutdated = Boolean(review.view?.isFullyOutdated);
  return async (format: WalkthroughExportFormat) => {
    try {
      const file = await walkthroughExportFile(result, format, t, fullyOutdated);
      if (!file) return;
      await saveFile(file);
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      toast.error(t('walkthrough.export.failed'));
    }
  };
};

export const WalkthroughExportMenu = ({ review, className, onPublish }: { review: ExportableReview; className?: string; onPublish?: () => void }) => {
  const { t } = useI18n();
  const exportWalkthrough = useWalkthroughExport(review);
  if (!exportWalkthrough) return null;
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <span className={cn('inline-flex shrink-0', className)}>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="ghost" size="sm" aria-label={t('walkthrough.export.menuAria')}>
                <Icon name="download" className="size-4" />
              </Button>
            </DropdownMenuTrigger>
          </span>
        </TooltipTrigger>
        <TooltipContent side="bottom" sideOffset={6}>{t('walkthrough.export.menuAria')}</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end">
        {onPublish && <DropdownMenuItem className="flex items-center gap-2" onClick={onPublish}>
          <Icon name="link" className="size-4" />
          {t('walkthrough.publish')}
        </DropdownMenuItem>}
        {EXPORT_CHOICES.map((choice) => (
          <DropdownMenuItem key={choice.format} className="flex items-center gap-2" onClick={() => { void exportWalkthrough(choice.format); }}>
            <Icon name={choice.icon} className="size-4" />
            <span className="typography-ui-label text-foreground">{t(choice.labelKey)}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

export const WalkthroughOptions = ({
  review,
  onPublish,
  hasView,
  size = 'default',
  onOpenChanges,
  allStopsCollapsed,
  onToggleAllStopsCollapsed,
  onActed,
}: {
  review: WalkthroughReview;
  onPublish?: () => void;
  hasView: boolean;
  size?: ControlSize;
  onOpenChanges?: () => void;
  allStopsCollapsed?: boolean;
  onToggleAllStopsCollapsed?: () => void;
  onActed?: () => void;
}) => {
  const { t } = useI18n();
  const exportWalkthrough = useWalkthroughExport(review);
  const actionClass = cn('w-full justify-start text-start whitespace-normal h-auto py-1', size === 'mobile' ? 'min-h-9' : 'min-h-7');
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col gap-1">
        <span className="typography-meta text-muted-foreground">{t('walkthrough.options.model')}</span>
        <WalkthroughModelPicker review={review} fieldTrigger className="w-full min-w-0" />
      </div>
      <div className="flex flex-col gap-1">
        <span className="typography-meta text-muted-foreground">{t('walkthrough.options.language')}</span>
        <WalkthroughLanguagePicker review={review} size={size} className="w-full" />
      </div>
      <WalkthroughGenerateButton review={review} hasView={hasView} size={size === 'mobile' ? 'default' : 'sm'} className="w-full" onActed={onActed} />
      <div className="flex flex-col gap-0.5 border-t border-border/60 pt-2">
      {hasView && onToggleAllStopsCollapsed && (
        <Button
          type="button"
          variant="ghost"
          size={size === 'mobile' ? 'default' : 'sm'}
          className={actionClass}
          onClick={() => {
            onToggleAllStopsCollapsed();
            onActed?.();
          }}
        >
          <Icon name="expand-up-down" className="size-4" />
          {allStopsCollapsed ? t('walkthrough.action.expandAllSteps') : t('walkthrough.action.collapseAllSteps')}
        </Button>
      )}
      {onOpenChanges && (
        <Button
          type="button"
          variant="ghost"
          size={size === 'mobile' ? 'default' : 'sm'}
          className={actionClass}
          onClick={() => {
            onOpenChanges();
            onActed?.();
          }}
        >
          <Icon name="arrow-left-right" className="size-4" />
          {t('contextPanel.mode.diff')}
        </Button>
      )}
      {onPublish && (
        <Button type="button" variant="ghost" size={size === 'mobile' ? 'default' : 'sm'} className={actionClass}
          onClick={() => { onActed?.(); onPublish(); }}>
          <Icon name="link" className="size-4" />
          {t('walkthrough.publish')}
        </Button>
      )}
      {exportWalkthrough && EXPORT_CHOICES.map((choice) => (
        <Button
          key={choice.format}
          type="button"
          variant="ghost"
          size={size === 'mobile' ? 'default' : 'sm'}
          className={actionClass}
          onClick={() => {
            onActed?.();
            void exportWalkthrough(choice.format);
          }}
        >
          <Icon name={choice.icon} className="size-4" />
          {t(choice.labelKey)}
        </Button>
      ))}
      <Button
        type="button"
        variant="ghost"
        size={size === 'mobile' ? 'default' : 'sm'}
        className={actionClass}
        onClick={() => {
          openWalkthroughGuide();
          onActed?.();
        }}
      >
        <Icon name="question" className="size-4" />
        {t('walkthrough.help.guide')}
      </Button>
      </div>
    </div>
  );
};
