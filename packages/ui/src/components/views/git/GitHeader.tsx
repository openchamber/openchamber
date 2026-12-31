import React from 'react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Icon } from "@/components/icon/Icon";
import type { IconName } from "@/components/icon/icons";
import { BranchSelector } from './BranchSelector';
import { NestedRepoPicker } from './NestedRepoPicker';
import type { GitDirectoriesEntry } from '@/lib/gitDirectories';
import { WorktreeBranchDisplay } from './WorktreeBranchDisplay';
import { SyncActions } from './SyncActions';
import { hasUncommittedTrackedChanges } from './changeStatus';
import type {
  GitStatus,
  GitIdentityProfile,
  GitRemote,
  GitRemoteComparison,
  GitHubPullRequest,
  PullRequestStack,
  CISummary,
} from '@/lib/api/types';
import { useI18n } from '@/lib/i18n';
import { identityDisplayName } from '@/lib/source-control/identity';
import { cn } from '@/lib/utils';
import { describeIdentityApplicability, type IdentityApplicability } from '@/lib/source-control/applyIdentity';
import { useDeviceInfo } from '@/lib/device';
import { useIsContributorWorktree } from '@/hooks/useIsContributorWorktree';
import { changeRequestCopy } from '@/lib/source-control/changeRequestCopy';
import { defaultSourceControlIdentities } from '@/lib/source-control/identity';
import { formatChangeRequestLabel } from '@/lib/source-control/providers/terminology';
import { useSourceControlDescriptorOf, useSourceControlProviderRegistry, useSourceControlProviders } from '@/lib/source-control/providers/registry';
import { ProviderIcon } from '@/components/sourceControl/ProviderIcon';
import { prVisualStateOf } from '@/lib/source-control/prVisualState';
import { ContextPanelHeaderToolbar } from '@/components/layout/contextPanelHeaderSlot';
import { useInContextPanelHeader } from '@/components/layout/contextPanelHeaderSlotContext';
import { repositoryLinkFromRemotes } from '@/lib/source-control/repositoryUrl';
import { useSourceControlAuthStore } from '@/stores/useSourceControlAuthStore';
import { openExternalUrl } from '@/lib/url';
import { useToolbarFit } from '@/components/views/useDiffToolbarFit';
import { useToolbarStep } from '@/hooks/useToolbarStep';
import { GIT_PANEL_HEADER_FIT, GIT_PANEL_REVIEW_MENU_STEP } from './gitPanelHeaderFit';
import { SpaceApplyButton } from '@/components/session/spaces/SpaceApplyButton';
import { traitsOf } from '@/lib/locations/traits';

type SyncAction = 'fetch' | 'pull' | 'sync' | 'publish' | null;

interface GitHeaderProps {
  directory: string;
  status: GitStatus | null;
  localBranches: string[];
  remoteBranches: string[];
  branchInfo: Record<string, { ahead?: number; behind?: number }> | undefined;
  syncAction: SyncAction;
  operationBlocked?: boolean;
  remotes: GitRemote[];
  onFetch: (remote: GitRemote) => void;
  onPull: (remote: GitRemote) => void;
  onSync: (remote: GitRemote) => void;
  onPublish: () => void;
  onChooseSyncTargets: () => void;
  onRemoveRemote: (remote: GitRemote) => void;
  removingRemoteName: string | null;
  onCheckoutBranch: (branch: string) => void;
  onCreateBranch: (name: string) => Promise<void>;
  onRenameBranch?: (oldName: string, newName: string) => Promise<void>;
  activeIdentityProfile: GitIdentityProfile | null;
  availableIdentities: GitIdentityProfile[];
  onSelectIdentity: (profile: GitIdentityProfile) => void;
  isApplyingIdentity: boolean;
  identityAttention?: string | null;
  identityApplicability?: (identity: GitIdentityProfile) => IdentityApplicability;
  onConfigureRepository?: () => void;
  onIdentityMenuOpen?: () => void;
  isWorktreeMode: boolean;
  onOpenStashes?: () => void;
  onOpenUpdateBranch?: () => void;
  onOpenReintegrateCommits?: () => void;
  scopeControl?: React.ReactNode;
  trailingControls?: React.ReactNode;
  onStartReview?: () => void;
  reviewSubmitting?: boolean;
  onOpenWalkthrough?: () => void;
  pullRequest?: GitHubPullRequest | null;
  pullRequestProvider?: string | null;
  prChecks?: CISummary | null;
  pullRequestStack?: PullRequestStack | null;
  onOpenPullRequest?: () => void;
  repositoryName?: string | null;
  repositoryOptions?: string[] | null;
  repositoryEntries?: ReadonlyMap<string, GitDirectoriesEntry>;
  repositoryRoot?: string | null;
  onSelectRepository?: (directory: string) => void;
}

const IDENTITY_ICON_MAP: Record<string, IconName> = {
  branch: 'git-branch',
  briefcase: 'briefcase',
  house: 'home',
  graduation: 'graduation-cap',
  code: 'code',
  heart: 'heart',
  user: 'user-3',
  fingerprint: 'fingerprint',
};

const IDENTITY_COLOR_MAP: Record<string, string> = {
  keyword: 'var(--syntax-keyword)',
  error: 'var(--status-error)',
  string: 'var(--syntax-string)',
  function: 'var(--syntax-function)',
  type: 'var(--syntax-type)',
  success: 'var(--status-success)',
  info: 'var(--status-info)',
  warning: 'var(--status-warning)',
};

function getIdentityColor(token?: string | null) {
  if (!token) {
    return 'var(--primary)';
  }
  return IDENTITY_COLOR_MAP[token] || 'var(--primary)';
}

interface IdentityIconProps {
  icon?: string | null;
  className?: string;
  colorToken?: string | null;
  quiet?: boolean;
}

const IdentityIcon: React.FC<IdentityIconProps> = ({ icon, className, colorToken, quiet = false }) => {
  const providers = useSourceControlProviderRegistry((state) => state.byId);
  const iconName = IDENTITY_ICON_MAP[icon ?? 'branch'];
  const provider = !iconName && icon ? providers.get(icon) : undefined;
  const style = quiet ? undefined : { color: getIdentityColor(colorToken) };
  if (provider) {
    return (
      <span className="inline-flex shrink-0" style={style}>
        <ProviderIcon descriptor={provider} className={className} />
      </span>
    );
  }
  return (
    <Icon
      name={iconName ?? 'user-3'}
      className={className}
      style={style}
    />
  );
};

interface IdentityDropdownProps {
  activeProfile: GitIdentityProfile | null;
  identities: GitIdentityProfile[];
  onSelect: (profile: GitIdentityProfile) => void;
  isApplying: boolean;
  iconOnly?: boolean;
  attention?: string | null;
  onConfigure?: () => void;
  applicability?: (identity: GitIdentityProfile) => IdentityApplicability;
  triggerClassName?: string;
  menuAlign?: 'start' | 'end';
  onOpen?: () => void;
  quiet?: boolean;
}

export const IdentityDropdown: React.FC<IdentityDropdownProps> = ({
  activeProfile,
  identities,
  onSelect,
  isApplying,
  iconOnly = false,
  attention = null,
  onConfigure,
  applicability,
  triggerClassName,
  menuAlign = 'end',
  onOpen,
  quiet = false,
}) => {
  const { t } = useI18n();
  const isDisabled = isApplying || identities.length === 0;

  return (
    <DropdownMenu onOpenChange={(open) => { if (open) onOpen?.(); }}>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              className={cn('min-w-0 max-w-[15rem] justify-start gap-1.5 px-2 py-1 typography-ui-label', triggerClassName)}
              disabled={isDisabled}
              aria-busy={isApplying}
              aria-label={t('gitView.header.identityTooltip')}
            >
              {isApplying ? (
                <Icon name="loader-4" className="size-4 animate-spin" />
              ) : (
                <IdentityIcon
                  icon={activeProfile?.icon}
                  colorToken={activeProfile?.color}
                  quiet={quiet}
                  className={cn('size-4', quiet && 'text-muted-foreground')}
                />
              )}
              {!iconOnly && (
                <span className="git-identity-label min-w-0 flex-1 truncate text-start">
                  {activeProfile ? identityDisplayName(activeProfile, t) : t('gitView.header.noIdentity')}
                </span>
              )}
              {attention ? (
                <Icon name="close-circle" className="size-3.5 shrink-0 text-[var(--status-error)]" />
              ) : null}
              <Icon name="arrow-down-s" className="size-4" />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent sideOffset={8}>
          {attention ?? (iconOnly && activeProfile ? identityDisplayName(activeProfile, t) : t('gitView.header.identityTooltip'))}
        </TooltipContent>
      </Tooltip>
      <DropdownMenuContent align={menuAlign} className="w-64 overflow-y-auto">
        {identities.length === 0 ? (
          <div className="px-2 py-1.5">
            <p className="typography-meta text-muted-foreground">
              {t('gitView.header.noProfiles')}
            </p>
          </div>
        ) : (
          identities.map((profile) => {
            const isSelected = activeProfile?.id === profile.id;
            const fit = applicability?.(profile) ?? { applicable: true as const };
            return (
              <DropdownMenuItem key={profile.id} disabled={!fit.applicable} onSelect={() => onSelect(profile)}>
                <span className="flex items-center gap-2">
                  <IdentityIcon
                    icon={profile.icon}
                    colorToken={profile.color}
                    className="size-4"
                  />
                  <span className="flex min-w-0 flex-col">
                    <span className="typography-ui-label text-foreground">
                      {identityDisplayName(profile, t)}
                    </span>
                    <span className="typography-meta text-muted-foreground">
                      {!fit.applicable ? describeIdentityApplicability(fit, t)
                        : profile.userEmail || t('gitView.identity.systemNoAuthor')}
                    </span>
                  </span>
                  {isSelected ? (
                    <Icon name="check" className="ms-auto size-4 text-foreground" />
                  ) : null}
                </span>
              </DropdownMenuItem>
            );
          })
        )}
        {onConfigure ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={onConfigure}>
              <Icon name="settings-3" className="size-4" />
              {t('gitView.context.configure')}
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

interface UpstreamStatusPillProps {
  comparison: GitRemoteComparison;
  trackingBranch: string | null;
  tooltipDelayMs?: number;
}

const UpstreamStatusPill: React.FC<UpstreamStatusPillProps> = ({
  comparison,
  trackingBranch,
  tooltipDelayMs = 1000,
}) => {
  const { t } = useI18n();
  const target = `${comparison.remote}/${comparison.branch}`;
  const isSynced = comparison.ahead === 0 && comparison.behind === 0;
  const tooltipText = trackingBranch
    ? t('gitView.header.upstreamTooltipTracking', { target, tracking: trackingBranch })
    : t('gitView.header.upstreamTooltip', { target });

  return (
    <Tooltip delayDuration={tooltipDelayMs}>
      <TooltipTrigger asChild>
        <div className="inline-flex h-7 max-w-full items-center gap-1.5 rounded-md bg-[color-mix(in_srgb,var(--foreground)_6%,transparent)] px-2 typography-micro text-muted-foreground">
          <Icon name="git-branch" className="size-3.5 shrink-0" />
          <span className="min-w-0 truncate text-foreground/80">{target}</span>
          {isSynced ? (
            <span className="tabular-nums text-muted-foreground">{t('gitView.header.upstreamSynced')}</span>
          ) : (
            <span className="inline-flex items-center gap-1 tabular-nums">
              {comparison.ahead > 0 ? (
                <span className="text-[var(--status-info)]">↑{comparison.ahead}</span>
              ) : null}
              {comparison.behind > 0 ? (
                <span className="text-[var(--status-warning)]">↓{comparison.behind}</span>
              ) : null}
            </span>
          )}
        </div>
      </TooltipTrigger>
      <TooltipContent sideOffset={8}>{tooltipText}</TooltipContent>
    </Tooltip>
  );
};

const GitHeaderBody: React.FC<GitHeaderProps> = ({
  directory,
  status,
  localBranches,
  remoteBranches,
  branchInfo,
  syncAction,
  operationBlocked = false,
  remotes,
  onFetch,
  onPull,
  onSync,
  onPublish,
  onChooseSyncTargets,
  onRemoveRemote,
  removingRemoteName,
  onCheckoutBranch,
  onCreateBranch,
  onRenameBranch,
  activeIdentityProfile,
  availableIdentities,
  onSelectIdentity,
  isApplyingIdentity,
  identityAttention = null,
  identityApplicability: identityApplicabilityOf,
  onConfigureRepository,
  onIdentityMenuOpen,
  isWorktreeMode,
  onOpenStashes,
  onOpenUpdateBranch,
  onOpenReintegrateCommits,
  scopeControl,
  trailingControls,
  onStartReview,
  reviewSubmitting = false,
  onOpenWalkthrough,
  pullRequest,
  pullRequestProvider,
  prChecks,
  pullRequestStack,
  onOpenPullRequest,
  repositoryName,
  repositoryOptions,
  repositoryEntries,
  repositoryRoot,
  onSelectRepository,
}) => {
  const inPanelHeader = useInContextPanelHeader();
  const { t } = useI18n();
  const { isMobile } = useDeviceInfo();
  const choosesPushDestination = useIsContributorWorktree(directory);
  const knownIdentities = useSourceControlAuthStore((state) => state.identities);
  const providers = useSourceControlProviders();
  const descriptorOf = useSourceControlDescriptorOf();
  const panelToolbarRef = React.useRef<HTMLDivElement | null>(null);
  const [repositoryMenuOpen, setRepositoryMenuOpen] = React.useState(false);
  const reviewInMenu = useToolbarStep(panelToolbarRef, GIT_PANEL_REVIEW_MENU_STEP, repositoryMenuOpen);
  useToolbarFit(panelToolbarRef, GIT_PANEL_HEADER_FIT);
  if (!status) {
    return null;
  }


  const repositoryLink = repositoryLinkFromRemotes(remotes, [...knownIdentities, ...defaultSourceControlIdentities(providers)], providers);
  const repositoryDescriptor = repositoryLink ? descriptorOf(repositoryLink.provider) : null;
  const pullRequestDescriptor = descriptorOf(pullRequestProvider);
  const hasReviewItems = Boolean(onStartReview || onOpenWalkthrough);
  const hasFoldedReviewItems = hasReviewItems && (!inPanelHeader || reviewInMenu);
  const hasRepositoryViewItems = Boolean(
    onOpenStashes || onOpenUpdateBranch || onOpenReintegrateCommits || hasFoldedReviewItems
  );

  const managementButtons = (
    <div className="flex items-center gap-1 shrink-0">
      {hasRepositoryViewItems || repositoryLink || hasReviewItems ? (
        <DropdownMenu onOpenChange={setRepositoryMenuOpen}>
          <Tooltip>
            <TooltipTrigger asChild>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  className="w-7 px-0"
                  aria-label={t('gitView.header.repositoryViews')}
                >
                  <Icon name="more-fill" className="size-4" />
                </Button>
              </DropdownMenuTrigger>
            </TooltipTrigger>
            <TooltipContent sideOffset={8}>{t('gitView.header.repositoryViews')}</TooltipContent>
          </Tooltip>
          <DropdownMenuContent align="end">
            {onOpenStashes ? (
              <DropdownMenuItem onSelect={onOpenStashes}>
                <Icon name="archive-stack" className="size-4" />
                {t('gitView.stashes.title')}
              </DropdownMenuItem>
            ) : null}
            {onOpenUpdateBranch ? (
              <DropdownMenuItem onSelect={onOpenUpdateBranch}>
                <Icon name="git-merge" className="size-4" />
                {t('gitView.header.updateBranch')}
              </DropdownMenuItem>
            ) : null}
            {onOpenReintegrateCommits ? (
              <DropdownMenuItem onSelect={onOpenReintegrateCommits}>
                <Icon name="split-cells-horizontal" className="size-4" />
                {t('gitView.integrate.title')}
              </DropdownMenuItem>
            ) : null}
            {hasFoldedReviewItems ? (
              <>
                {(onOpenStashes || onOpenUpdateBranch || onOpenReintegrateCommits) ? <DropdownMenuSeparator /> : null}
                {onStartReview ? (
                  <DropdownMenuItem disabled={reviewSubmitting} onSelect={onStartReview}>
                    <Icon name={reviewSubmitting ? 'loader-4' : 'search-eye'} className={cn('size-4', reviewSubmitting && 'animate-spin')} />
                    {t('chat.work.reviewHint.aiReview')}
                  </DropdownMenuItem>
                ) : null}
                {onOpenWalkthrough ? (
                  <DropdownMenuItem onSelect={onOpenWalkthrough}>
                    <Icon name="route" className="size-4" />
                    {t('walkthrough.action.open')}
                  </DropdownMenuItem>
                ) : null}
              </>
            ) : null}
            {repositoryLink ? (
              <>
                {hasRepositoryViewItems ? <DropdownMenuSeparator /> : null}
                <DropdownMenuItem onSelect={() => { void openExternalUrl(repositoryLink.url); }}>
                  {repositoryDescriptor ? <ProviderIcon descriptor={repositoryDescriptor} className="size-4" /> : null}
                  {t('gitView.header.openRepository', { provider: repositoryDescriptor?.label ?? repositoryLink.provider })}
                </DropdownMenuItem>
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </div>
  );

  const inlineReviewButtons = inPanelHeader && hasReviewItems ? (
    <>
      {onStartReview ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="outline"
              size="sm"
              onClick={onStartReview}
              disabled={reviewSubmitting}
              aria-busy={reviewSubmitting}
              className="git-header__review-button h-7 shrink-0 gap-1.5 px-2"
              aria-label={t('diffView.actions.reviewAria')}
            >
              {reviewSubmitting
                ? <Icon name="loader-4" className="size-4 animate-spin" />
                : <Icon name="search-eye" className="size-4" />}
              <span className="git-header__review-label typography-ui-label">{t('chat.work.reviewHint.aiReview')}</span>
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom" sideOffset={6}>{t('contextTooltips.diff.review')}</TooltipContent>
        </Tooltip>
      ) : null}
      {onOpenWalkthrough ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="outline"
              size="sm"
              onClick={onOpenWalkthrough}
              className="git-header__review-button h-7 shrink-0 gap-1.5 px-2"
              aria-label={t('walkthrough.action.open')}
            >
              <Icon name="route" className="size-4" />
              <span className="git-header__review-label typography-ui-label">{t('walkthrough.action.open')}</span>
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom" sideOffset={6}>{t('contextTooltips.diff.walkthrough')}</TooltipContent>
        </Tooltip>
      ) : null}
    </>
  ) : null;

  const prChecksColor = prChecks
    ? prChecks.state === 'success'
      ? 'var(--status-success)'
      : prChecks.state === 'failure'
        ? 'var(--status-error)'
        : 'var(--status-warning)'
    : null;

  const prVisualState = pullRequest
    ? prVisualStateOf({
      state: pullRequest.state,
      draft: pullRequest.draft,
      checksState: prChecks?.state,
      mergeable: pullRequest.mergeable,
      mergeableState: pullRequest.mergeableState,
    })
    : null;

  const stackPosition = pullRequest && pullRequestStack
    ? pullRequestStack.layers.findIndex((layer) => layer.number === pullRequest.number) + 1
    : 0;

  const prChip = pullRequest && onOpenPullRequest ? (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          onClick={onOpenPullRequest}
          className="gap-1.5 px-2 typography-micro"
        >
          <Icon
            name="git-pull-request"
            className="size-3.5"
            style={{ color: `var(--pr-${prVisualState})` }}
          />
          <span className="tabular-nums text-foreground/80">{formatChangeRequestLabel(pullRequestDescriptor, pullRequest.number)}</span>
          {pullRequestStack && stackPosition > 0 ? (
            <span className="inline-flex items-center gap-0.5 tabular-nums text-muted-foreground">
              <Icon name="stack" className="size-3" />
              {t('stacks.preview.position', { position: stackPosition, size: pullRequestStack.layers.length })}
            </span>
          ) : null}
          {prChecksColor ? (
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 rounded-full"
              style={{ backgroundColor: prChecksColor }}
            />
          ) : null}
        </Button>
      </TooltipTrigger>
      <TooltipContent sideOffset={8}>{t(changeRequestCopy('gitView.header.openPullRequest', pullRequestDescriptor.terminology.changeRequest))}</TooltipContent>
    </Tooltip>
  ) : null;

  const syncButtons = traitsOf(directory).isolated ? null : (
    <SyncActions
      syncAction={syncAction}
      remotes={remotes}
      onFetch={onFetch}
      onPull={onPull}
      onSync={onSync}
      onPublish={onPublish}
      onChooseSyncTargets={onChooseSyncTargets}
      currentBranch={status.current}
      hasTracking={Boolean(status.tracking)}
      onRemoveRemote={onRemoveRemote}
      removingRemoteName={removingRemoteName}
      disabled={!status || operationBlocked}
      iconOnly={true}

      aheadCount={status.ahead}
      behindCount={status.behind}
      trackingRemoteName={status.tracking?.split('/')[0]}
      trackingBranch={status.tracking}
      hasUncommittedChanges={hasUncommittedTrackedChanges(status.files)}
      choosesPushDestination={choosesPushDestination}
    />
  );

  const upstreamStatusPill = status.upstreamComparison ? (
    <UpstreamStatusPill
      comparison={status.upstreamComparison}
      trackingBranch={status.tracking}
      tooltipDelayMs={1000}
    />
  ) : null;

  const identityControl = (
    <IdentityDropdown
      iconOnly
      activeProfile={activeIdentityProfile}
      identities={availableIdentities}
      onSelect={onSelectIdentity}
      isApplying={isApplyingIdentity}
      attention={identityAttention}
      onConfigure={onConfigureRepository}
      onOpen={onIdentityMenuOpen}
      applicability={identityApplicabilityOf}
    />
  );

  const showRepositoryPicker = Boolean(repositoryOptions && repositoryOptions.length > 1 && onSelectRepository);
  const branchControls = (
    <div data-git-header-pickers="" className="flex min-w-0 flex-1 items-center gap-1">
      {showRepositoryPicker && repositoryOptions && onSelectRepository ? (
        <NestedRepoPicker
          repositories={repositoryOptions}
          selectedRepository={directory}
          onSelectRepository={onSelectRepository}
          repositoryRoot={repositoryRoot ?? undefined}
          repositoryEntries={repositoryEntries}
        />
      ) : null}
      {isWorktreeMode && !isMobile ? (
        <WorktreeBranchDisplay
          currentBranch={status.current}
          onRename={onRenameBranch}
        />
      ) : (
        <BranchSelector
          directory={directory}
          currentBranch={status.current}
          localBranches={localBranches}
          remoteBranches={remoteBranches}
          branchInfo={branchInfo}
          currentBranchAhead={status.ahead}
          onCheckout={onCheckoutBranch}
          onCreate={onCreateBranch}
          switchBlockedNotice={(status.files?.length ?? 0) > 0 ? t('gitView.branch.switchBlockedNotice') : null}
        />
      )}
      {!showRepositoryPicker && repositoryName ? (
        <span dir="ltr" data-git-header-repository="" className="min-w-0 shrink-[100] truncate typography-ui-label text-muted-foreground">{repositoryName}</span>
      ) : null}
    </div>
  );

  if (inPanelHeader) {
    return (
      <>
        <ContextPanelHeaderToolbar>
          <div ref={panelToolbarRef} className="flex min-w-0 flex-1 items-center gap-1.5 pe-1">
            {scopeControl}
            <div className="min-w-0 flex-1" />
            <SpaceApplyButton directory={directory} />
            {inlineReviewButtons}
            {managementButtons}
            <div className="shrink-0">{syncButtons}</div>
            {trailingControls}
          </div>
        </ContextPanelHeaderToolbar>
        <header className="flex h-10 min-w-0 items-center gap-1 px-3">
          <div className="shrink-0">{identityControl}</div>
          <div data-git-header-branch-shrinks="" className="flex min-w-0 flex-1 items-center">{branchControls}</div>
          {prChip ? <div className="shrink-0">{prChip}</div> : null}
          {upstreamStatusPill ? (
            <div className="min-w-0 shrink">{upstreamStatusPill}</div>
          ) : null}
        </header>
      </>
    );
  }

  return (
    <header className="@container/git-header px-3 py-2 bg-transparent">
      <div className="flex items-center justify-between gap-2 min-w-0">
        {branchControls}
        <div className="flex shrink-0 items-center gap-1">
          {identityControl}
        </div>
      </div>

      <div className="mt-3 flex h-8 min-w-0 items-center gap-2">
        {prChip ? <div className="shrink-0">{prChip}</div> : null}
        <div className="min-w-0 flex-1" />
        {upstreamStatusPill ? (
          <div className="min-w-0 shrink">{upstreamStatusPill}</div>
        ) : null}
        <SpaceApplyButton directory={directory} />
        {managementButtons}
        <div className="shrink-0">{syncButtons}</div>
      </div>
    </header>
  );
};

export const GitHeader = React.memo(GitHeaderBody);
