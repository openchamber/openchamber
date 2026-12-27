import { computed, effect, Text, untracked, View } from "nsh";
import type { JSX } from "nsh";

import { hasUncommittedTrackedChanges } from "@/components/views/git/changeStatus";
import type {
  CISummary,
  GitHubPullRequest,
  GitIdentityProfile,
  GitRemote,
  GitStatus,
  PullRequestStack,
  SourceControlIdentity,
} from "@/lib/api/types";
import type { IdentityApplicability } from "@/lib/source-control/applyIdentity";
import { changeRequestCopy } from "@/lib/source-control/changeRequestCopy";
import { defaultSourceControlIdentities, identityDisplayName } from "@/lib/source-control/identity";
import { unknownProviderDescriptor, type SourceControlProviderDescriptor } from "@/lib/source-control/providers/descriptor";
import { formatChangeRequestLabel } from "@/lib/source-control/providers/terminology";
import { prVisualStateOf } from "@/lib/source-control/prVisualState";
import { repositoryLinkFromRemotes } from "@/lib/source-control/repositoryUrl";

import { openUrl } from "../host/open-url";
import { t, translate } from "../lib/i18n";
import { Button } from "./button";
import { cx } from "./class-names";
import { ContextPanelHeaderToolbar, useInContextPanelHeader } from "./context-panel-header-slot";
import { DropdownMenu, DropdownMenuItem, DropdownMenuSeparator } from "./dropdown-menu/dropdown-menu";
import { BranchSelector } from "./git-branch-selector";
import type { BranchSelectorProps } from "./git-branch-selector";
import { Icon } from "./icon";
import type { IconName } from "./icons";
import { whileShown } from "./live-props";
import { NestedRepoPicker } from "./nested-repo-picker";
import { ProviderIcon } from "./provider-icon";
import { SpaceApplyButton } from "./space-apply-button";
import { SyncActions } from "./sync-actions";
import { toolbarFit } from "./toolbar-fit";
import { TooltipContent, TooltipView, useWebHeaderTooltip } from "./tooltip";
import { WorktreeBranchDisplay } from "./worktree-branch-display";

const PANEL_FIT_STEPS = 5;

type SyncAction = "fetch" | "pull" | "sync" | "publish" | null;

const IDENTITY_ICON_MAP = new Map<string, IconName>([
  ["branch", "git-branch"],
  ["briefcase", "briefcase"],
  ["house", "home"],
  ["graduation", "graduation-cap"],
  ["code", "code"],
  ["heart", "heart"],
  ["user", "user-3"],
  ["fingerprint", "fingerprint"],
]);

const IDENTITY_COLOR_CLASS = new Map<string, string>([
  ["keyword", "text-syntax-keyword"],
  ["error", "text-status-error"],
  ["string", "text-syntax-string"],
  ["function", "text-syntax-function"],
  ["type", "text-syntax-type"],
  ["success", "text-status-success"],
  ["info", "text-status-info"],
  ["warning", "text-status-warning"],
]);

const identityColorClass = (token?: string | null) => (token ? IDENTITY_COLOR_CLASS.get(token) ?? "text-primary" : "text-primary");

const PR_COLOR_CLASS = {
  draft: "text-pr-draft",
  open: "text-pr-open",
  blocked: "text-pr-blocked",
  merged: "text-pr-merged",
  closed: "text-pr-closed",
} as const;

const tip = (text: string, options: { side?: "top" | "bottom"; sideOffset?: number; delay?: number } = {}) => (
  <TooltipContent side={options.side} sideOffset={options.sideOffset ?? 8} delay={options.delay}><Text>{text}</Text></TooltipContent>
);

type DescriptorLookup = (id: string | null | undefined) => SourceControlProviderDescriptor;

const lookupOf = (providers: readonly SourceControlProviderDescriptor[] | undefined): DescriptorLookup => (id) => (
  (id ? providers?.find((descriptor) => descriptor.id === id) : undefined) ?? unknownProviderDescriptor(id ?? "")
);

function IdentityIcon(props: {
  icon?: string | null;
  class?: string;
  providerClass?: string;
  colorToken?: string | null;
  quiet?: boolean;
  providers?: readonly SourceControlProviderDescriptor[];
}) {
  return () => {
    const iconName = IDENTITY_ICON_MAP.get(props.icon ?? "branch");
    const provider = !iconName && props.icon ? props.providers?.find((descriptor) => descriptor.id === props.icon) : undefined;
    const color = props.quiet ? undefined : identityColorClass(props.colorToken);
    if (provider) {
      return (
        <View class={cx("shrink-0 flex-row", color)}>
          <ProviderIcon descriptor={provider} className={cx(props.class, props.providerClass)} />
        </View>
      );
    }
    return <Icon name={iconName ?? "user-3"} class={cx(props.class, color)} />;
  };
}

export type IdentityDropdownProps = {
  activeProfile: GitIdentityProfile | null;
  identities: GitIdentityProfile[];
  onSelect: (profile: GitIdentityProfile) => void;
  isApplying: boolean;
  iconOnly?: boolean;
  attention?: string | null;
  onConfigure?: () => void;
  applicability?: (identity: GitIdentityProfile) => IdentityApplicability;
  describeApplicability?: (applicability: IdentityApplicability) => string;
  triggerClass?: string;
  triggerClassName?: string;
  menuAlign?: "start" | "end";
  onOpen?: () => void;
  quiet?: boolean;
  sourceControlProviders?: readonly SourceControlProviderDescriptor[];
  testID?: string;
};

export function IdentityDropdown(props: IdentityDropdownProps) {
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  const iconOnly = () => props.iconOnly ?? false;
  const quiet = () => props.quiet ?? false;
  const attention = () => props.attention ?? null;
  const active = () => props.activeProfile;
  const activeName = () => {
    const profile = active();
    return profile ? identityDisplayName(profile, t) : null;
  };
  const tooltipText = () => attention() ?? (iconOnly() ? activeName() : null) ?? t("gitView.header.identityTooltip");
  const item = (profile: () => GitIdentityProfile, index: () => number) => {
    const fit = computed(() => props.applicability?.(profile()) ?? { applicable: true as const });
    const detail = () => {
      const applicability = fit();
      return applicability.applicable ? profile().userEmail || t("gitView.identity.systemNoAuthor") : props.describeApplicability?.(applicability) ?? "";
    };
    return (
      <DropdownMenuItem testID={part(`identity-${index()}`)} disabled={!fit().applicable} onSelect={() => props.onSelect(profile())}>
        <View class="min-w-0 flex-1 flex-row items-center gap-2">
          <IdentityIcon icon={profile().icon} colorToken={profile().color} providers={props.sourceControlProviders} class="size-4 shrink-0" providerClass="text-muted-foreground" />
          <View class="min-w-0 flex-1 flex-col">
            <Text class="text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-foreground">{identityDisplayName(profile(), t)}</Text>
            <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{detail()}</Text>
          </View>
          <If when={active()?.id === profile().id}><Icon name="check" class="size-4 shrink-0 text-foreground" /></If>
        </View>
      </DropdownMenuItem>
    );
  };
  return (
    <TooltipView class="min-w-0 flex-row" tooltip={tip(tooltipText())}>
      <DropdownMenu
        testID={part("menu")}
        align={props.menuAlign ?? "end"}
        contentClass="w-64"
        onOpenChange={(open) => { if (open) props.onOpen?.(); }}
        trigger={(
          <Button
            testID={props.testID}
            variant="ghost"
            size="sm"
            class={cx(
              "min-w-0 max-w-[15rem] justify-start gap-1.5 px-2 py-1 text-[13.5px] leading-[20px]",
              !quiet() && identityColorClass(active()?.color),
              props.triggerClass ?? props.triggerClassName,
            )}
            disabled={props.isApplying || props.identities.length === 0}
            accessibilityLabel={t("gitView.header.identityTooltip")}
          >
            <If
              when={props.isApplying}
              else={(
                <IdentityIcon
                  icon={active()?.icon}
                  colorToken={active()?.color}
                  quiet={quiet()}
                  providers={props.sourceControlProviders}
                  class={cx("size-4", quiet() && "text-muted-foreground")}
                />
              )}
            >
              <Icon name="loader-4" class="size-4 animate-spin" />
            </If>
            <If when={!iconOnly()}>
              <Text class="git-identity-label min-w-0 flex-1 truncate text-start">{activeName() ?? t("gitView.header.noIdentity")}</Text>
            </If>
            <If when={attention()}><Icon name="close-circle" class="size-3.5 shrink-0 text-status-error" /></If>
            <Icon name="arrow-down-s" class="size-4 opacity-60" />
          </Button>
        )}
      >
        <If when={props.identities.length === 0}>
          <View class="px-2 py-1.5">
            <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{t("gitView.header.noProfiles")}</Text>
          </View>
        </If>
        <Each of={props.identities} key={(profile) => profile.id}>{(profile, index) => item(profile, index)}</Each>
        <If when={Boolean(props.onConfigure)}>
          <DropdownMenuSeparator />
          <DropdownMenuItem testID={part("configure")} onSelect={() => props.onConfigure?.()}>
            <Icon name="settings-3" class="size-4 text-muted-foreground" />
            <Text>{t("gitView.context.configure")}</Text>
          </DropdownMenuItem>
        </If>
      </DropdownMenu>
    </TooltipView>
  );
}

function UpstreamStatusPill(props: { comparison: NonNullable<GitStatus["upstreamComparison"]>; trackingBranch: string | null; testID?: string }) {
  return () => {
    const { comparison } = props;
    const target = `${comparison.remote}/${comparison.branch}`;
    const synced = comparison.ahead === 0 && comparison.behind === 0;
    const tooltipText = props.trackingBranch
      ? t("gitView.header.upstreamTooltipTracking", { target, tracking: props.trackingBranch })
      : t("gitView.header.upstreamTooltip", { target });
    return (
      <TooltipView
        testID={props.testID}
        tooltip={tip(tooltipText, { delay: 1000 })}
        class="h-7 max-w-full flex-row items-center gap-1.5 rounded-md border border-interactive-border bg-surface-elevated px-2 text-[12px] leading-[17px] text-muted-foreground"
      >
        <Icon name="git-branch" class="size-3.5 shrink-0" />
        <Text class="min-w-0 truncate text-foreground/80">{target}</Text>
        {synced ? (
          <Text class="tabular-nums text-muted-foreground">{t("gitView.header.upstreamSynced")}</Text>
        ) : (
          <View class="flex-row items-center gap-1">
            {comparison.ahead > 0 ? <Text class="tabular-nums text-status-info">{`↑${comparison.ahead}`}</Text> : null}
            {comparison.behind > 0 ? <Text class="tabular-nums text-status-warning">{`↓${comparison.behind}`}</Text> : null}
          </View>
        )}
      </TooltipView>
    );
  };
}

export type GitHeaderProps = {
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
  branchMemory?: Pick<BranchSelectorProps, "getRecentBranches" | "rememberRecentBranch" | "getGitUnpushedBranchCounts">;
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
  scopeControl?: JSX.Element;
  scopeText?: string;
  onScopeShortChange?: (short: boolean) => void;
  trailingControls?: JSX.Element;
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
  repositoryRoot?: string | null;
  onSelectRepository?: (directory: string) => void;
  deviceIsMobile?: boolean;
  choosesPushDestination?: boolean;
  isolated?: boolean;
  sourceControlIdentities?: readonly SourceControlIdentity[];
  sourceControlProviders?: readonly SourceControlProviderDescriptor[];
  describeIdentityApplicability?: (applicability: IdentityApplicability) => string;
  reviewInMenu?: boolean;
  onOpenExternalUrl?: (url: string) => void;
  testID?: string;
};

export function GitHeader(props: GitHeaderProps) {
  const reviewHint = useWebHeaderTooltip();
  const inPanel = useInContextPanelHeader();
  const fit = toolbarFit(PANEL_FIT_STEPS, () => JSON.stringify([
    props.repositoryName, props.status?.ahead, props.status?.behind, props.status?.tracking, props.scopeText, Boolean(props.onStartReview), Boolean(props.onOpenWalkthrough),
  ]));
  const compactReviewActions = () => fit.step() >= 1;
  effect(() => props.onScopeShortChange?.(fit.isLast()));
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  const providers = computed(() => props.sourceControlProviders ?? []);
  const descriptorOf = computed(() => lookupOf(providers()));
  const repositoryLink = computed(() => {
    const link = repositoryLinkFromRemotes(
      props.remotes,
      [...(props.sourceControlIdentities ?? []), ...defaultSourceControlIdentities(providers())],
      providers(),
    );
    return link ? { url: link.url, provider: link.provider, descriptor: descriptorOf()(link.provider) } : null;
  });
  const pullRequestDescriptor = computed(() => descriptorOf()(props.pullRequestProvider));
  const hasReviewItems = () => Boolean(props.onStartReview || props.onOpenWalkthrough);
  const hasFoldedReviewItems = () => hasReviewItems() && (!inPanel() || props.reviewInMenu === true || fit.step() >= 4);
  const hasWorkflowItems = () => Boolean(props.onOpenStashes || props.onOpenUpdateBranch || props.onOpenReintegrateCommits);
  const reviewSubmitting = () => props.reviewSubmitting ?? false;
  const openRepository = () => {
    const url = repositoryLink()?.url;
    if (!url) return;
    if (props.onOpenExternalUrl) props.onOpenExternalUrl(url);
    else void openUrl(url);
  };
  const hasStatus = computed(() => props.status !== null);

  const repositoryViews = () => (
    <View class="shrink-0 flex-row items-center gap-1">
      <If when={hasWorkflowItems() || hasReviewItems() || repositoryLink() !== null}>
        <TooltipView class="flex-row" tooltip={tip(t("gitView.header.repositoryViews"))}>
          <DropdownMenu
            testID={part("repository-menu")}
            align="end"
            trigger={(
              <Button testID={part("repository-views")} variant="ghost" size="sm" class="w-7 px-0" accessibilityLabel={t("gitView.header.repositoryViews")}>
                <Icon name="more-fill" class="size-4" />
              </Button>
            )}
          >
            <If when={Boolean(props.onOpenStashes)}>
              <DropdownMenuItem testID={part("stashes")} onSelect={() => props.onOpenStashes?.()}>
                <Icon name="archive-stack" class="size-4 text-muted-foreground" />
                <Text>{t("gitView.stashes.title")}</Text>
              </DropdownMenuItem>
            </If>
            <If when={Boolean(props.onOpenUpdateBranch)}>
              <DropdownMenuItem testID={part("update-branch")} onSelect={() => props.onOpenUpdateBranch?.()}>
                <Icon name="git-merge" class="size-4 text-muted-foreground" />
                <Text>{t("gitView.header.updateBranch")}</Text>
              </DropdownMenuItem>
            </If>
            <If when={Boolean(props.onOpenReintegrateCommits)}>
              <DropdownMenuItem testID={part("reintegrate")} onSelect={() => props.onOpenReintegrateCommits?.()}>
                <Icon name="split-cells-horizontal" class="size-4 text-muted-foreground" />
                <Text>{t("gitView.integrate.title")}</Text>
              </DropdownMenuItem>
            </If>
            <If when={hasFoldedReviewItems()}>
              <If when={hasWorkflowItems()}><DropdownMenuSeparator /></If>
              <If when={Boolean(props.onStartReview)}>
                <DropdownMenuItem testID={part("review-item")} disabled={reviewSubmitting()} onSelect={() => props.onStartReview?.()}>
                  <Icon name={reviewSubmitting() ? "loader-4" : "search-eye"} class={cx("size-4 text-muted-foreground", reviewSubmitting() && "animate-spin")} />
                  <Text>{t("chat.work.reviewHint.aiReview")}</Text>
                </DropdownMenuItem>
              </If>
              <If when={Boolean(props.onOpenWalkthrough)}>
                <DropdownMenuItem testID={part("walkthrough-item")} onSelect={() => props.onOpenWalkthrough?.()}>
                  <Icon name="route" class="size-4 text-muted-foreground" />
                  <Text>{t("walkthrough.action.open")}</Text>
                </DropdownMenuItem>
              </If>
            </If>
            <If when={repositoryLink()}>
              {(link) => (
                <>
                  <If when={hasWorkflowItems() || hasFoldedReviewItems()}><DropdownMenuSeparator /></If>
                  <DropdownMenuItem testID={part("open-repository")} onSelect={openRepository}>
                    <ProviderIcon descriptor={link().descriptor} className="size-4 text-muted-foreground" />
                    <Text>{t("gitView.header.openRepository", { provider: link().descriptor.label })}</Text>
                  </DropdownMenuItem>
                </>
              )}
            </If>
          </DropdownMenu>
        </TooltipView>
      </If>
    </View>
  );

  const inlineReviewButtons = () => (
    <If when={hasReviewItems() && fit.step() < 4}>
      <If when={Boolean(props.onStartReview)}>
        <Button
          testID={part("review")}
          onFocus={reviewHint.events.onFocus}
          onBlur={reviewHint.events.onBlur}
          tooltip={<TooltipContent side="bottom" sideOffset={6} open={reviewHint.open() || undefined}><Text>{t("contextTooltips.diff.review")}</Text></TooltipContent>}
          variant="outline"
          size="sm"
          onPress={() => props.onStartReview?.()}
          disabled={reviewSubmitting()}
          class={compactReviewActions() ? "size-7 shrink-0 px-0" : "h-7 shrink-0 gap-1.5 px-2"}
          accessibilityLabel={t("diffView.actions.reviewAria")}
        >
          <Icon name={reviewSubmitting() ? "loader-4" : "search-eye"} class={reviewSubmitting() ? "size-4 animate-spin" : "size-4 text-primary-text"} />
          <If when={!compactReviewActions()}><Text class="text-[13.5px] leading-[20px]">{t("chat.work.reviewHint.aiReview")}</Text></If>
        </Button>
      </If>
      <If when={Boolean(props.onOpenWalkthrough)}>
        <TooltipView class="shrink-0 flex-row" tooltip={tip(t("contextTooltips.diff.walkthrough"), { side: "bottom", sideOffset: 6 })}>
          <Button
            testID={part("walkthrough")}
            variant="outline"
            size="sm"
            onPress={() => props.onOpenWalkthrough?.()}
            class={compactReviewActions() ? "size-7 shrink-0 px-0" : "h-7 shrink-0 gap-1.5 px-2"}
            accessibilityLabel={t("walkthrough.action.open")}
          >
            <Icon name="route" class="size-4" />
            <If when={!compactReviewActions()}><Text class="text-[13.5px] leading-[20px]">{t("walkthrough.action.open")}</Text></If>
          </Button>
        </TooltipView>
      </If>
    </If>
  );

  const shownPullRequest = computed(() => {
    const pullRequest = props.pullRequest;
    if (!pullRequest || !props.onOpenPullRequest) return null;
    const checks = props.prChecks;
    const stack = props.pullRequestStack;
    const visualState = prVisualStateOf({
      state: pullRequest.state, draft: pullRequest.draft, checksState: checks?.state,
      mergeable: pullRequest.mergeable, mergeableState: pullRequest.mergeableState,
    });
    return {
      label: formatChangeRequestLabel(pullRequestDescriptor(), pullRequest.number),
      color: visualState ? PR_COLOR_CLASS[visualState] : undefined,
      checks: checks ? checks.state === "success" ? "bg-status-success" : checks.state === "failure" ? "bg-status-error" : "bg-status-warning" : null,
      position: stack ? stack.layers.findIndex((layer) => layer.number === pullRequest.number) + 1 : 0,
      size: stack?.layers.length ?? 0,
    };
  });
  const pullRequestChip = () => (
    <If when={shownPullRequest()}>
      {(shown) => (
        <View class="shrink-0">
          <TooltipView
            class="flex-row"
            tooltip={tip(translate(changeRequestCopy("gitView.header.openPullRequest", pullRequestDescriptor().terminology.changeRequest)))}
          >
            <Button testID={part("pull-request")} variant="ghost" size="sm" onPress={() => props.onOpenPullRequest?.()} class="gap-1.5 px-2 text-[12px] leading-[17px]">
              <Icon name="git-pull-request" class={cx("size-3.5", shown().color)} />
              <Text class="tabular-nums text-foreground/80">{shown().label}</Text>
              <If when={shown().position > 0}>
                <View class="flex-row items-center gap-0.5 text-muted-foreground">
                  <Icon name="stack" class="size-3" />
                  <Text class="tabular-nums">{t("stacks.preview.position", { position: shown().position, size: shown().size })}</Text>
                </View>
              </If>
              <If when={shown().checks}>{(checks) => <View accessibilityElementsHidden class={cx("h-1.5 w-1.5 rounded-full", checks())} />}</If>
            </Button>
          </TooltipView>
        </View>
      )}
    </If>
  );

  const syncButtons = (status: () => GitStatus) => (
    <View class="shrink-0">
      <If when={!props.isolated}>
        <SyncActions
          testID={part("sync")}
          syncAction={props.syncAction}
          remotes={props.remotes}
          onFetch={(remote: GitRemote) => props.onFetch(remote)}
          onPull={(remote: GitRemote) => props.onPull(remote)}
          onSync={(remote: GitRemote) => props.onSync(remote)}
          onPublish={() => props.onPublish()}
          onChooseSyncTargets={() => props.onChooseSyncTargets()}
          currentBranch={status().current}
          hasTracking={Boolean(status().tracking)}
          onRemoveRemote={(remote: GitRemote) => props.onRemoveRemote(remote)}
          removingRemoteName={props.removingRemoteName}
          disabled={props.operationBlocked === true}
          iconOnly
          aheadCount={status().ahead}
          density={fit.step() >= 3 ? "tight" : fit.step() >= 2 ? "compact" : "full"}
          behindCount={status().behind}
          trackingRemoteName={status().tracking?.split("/")[0]}
          trackingBranch={status().tracking}
          hasUncommittedChanges={hasUncommittedTrackedChanges(status().files)}
          choosesPushDestination={props.choosesPushDestination ?? false}
        />
      </If>
    </View>
  );

  const upstreamPill = (status: () => GitStatus) => (
    <If when={status().upstreamComparison}>
      {(comparison) => (
        <View class="min-w-0 shrink">
          <UpstreamStatusPill testID={part("upstream")} comparison={comparison()} trackingBranch={status().tracking} />
        </View>
      )}
    </If>
  );

  const identityControl = () => (
    <IdentityDropdown
      testID={part("identity")}
      iconOnly
      activeProfile={props.activeIdentityProfile}
      identities={props.availableIdentities}
      onSelect={(profile: GitIdentityProfile) => props.onSelectIdentity(profile)}
      isApplying={props.isApplyingIdentity}
      attention={props.identityAttention ?? null}
      onConfigure={props.onConfigureRepository}
      onOpen={() => props.onIdentityMenuOpen?.()}
      applicability={props.identityApplicability}
      describeApplicability={props.describeIdentityApplicability}
      sourceControlProviders={providers()}
    />
  );

  const showRepositoryPicker = computed(() => (props.repositoryOptions?.length ?? 0) > 1 && Boolean(props.onSelectRepository));
  const branchControls = (status: () => GitStatus) => (
    <View testID={part("pickers")} class="min-w-0 flex-1 flex-row items-center gap-1">
      <If when={showRepositoryPicker()}>
        <NestedRepoPicker
          testID={part("repository")}
          repositories={props.repositoryOptions ?? []}
          selectedRepository={props.directory}
          onSelectRepository={(directory: string) => props.onSelectRepository?.(directory)}
          repositoryRoot={props.repositoryRoot ?? undefined}
        />
      </If>
      <If
        when={props.isWorktreeMode && !props.deviceIsMobile}
        else={(
          <BranchSelector
            directory={props.directory}
            currentBranch={status().current}
            localBranches={props.localBranches}
            remoteBranches={props.remoteBranches}
            branchInfo={props.branchInfo}
            currentBranchAhead={status().ahead}
            onCheckout={(branch: string) => props.onCheckoutBranch(branch)}
            onCreate={(name: string) => props.onCreateBranch(name)}
            getRecentBranches={props.branchMemory?.getRecentBranches}
            rememberRecentBranch={props.branchMemory?.rememberRecentBranch}
            getGitUnpushedBranchCounts={props.branchMemory?.getGitUnpushedBranchCounts}
            switchBlockedNotice={(status().files?.length ?? 0) > 0 ? t("gitView.branch.switchBlockedNotice") : null}
          />
        )}
      >
        <WorktreeBranchDisplay testID={part("worktree-branch")} currentBranch={status().current} onRename={props.onRenameBranch} />
      </If>
      <If when={!showRepositoryPicker() && props.repositoryName}>
        <Text
          testID={part("repository")}
          class="min-w-0 shrink-[100] truncate text-[13.5px] leading-[20px] text-muted-foreground"
          style={{ writingDirection: "ltr" }}
        >
          {props.repositoryName}
        </Text>
      </If>
    </View>
  );

  return () => {
    const initial = hasStatus() ? untracked(() => props.status) : null;
    if (!initial) return null;
    const status = whileShown<GitStatus>(initial, () => props.status);
    if (inPanel()) {
      return (
        <>
          <ContextPanelHeaderToolbar>
            <View class="min-w-0 flex-1 flex-row overflow-hidden" onLayout={({ bounds }) => fit.onAvailable(bounds.size.width)}>
              <View class={cx("grow flex-row items-center gap-1.5 pe-1", fit.isLast() ? "min-w-0 shrink" : "shrink-0")} ref={fit.row} onLayout={fit.onContent}>
                {props.scopeControl}
                <View class="min-w-0 flex-1" />
                <SpaceApplyButton directory={props.directory} compact={fit.step() >= 2} />
                {inlineReviewButtons()}
                {repositoryViews()}
                {syncButtons(status)}
                {props.trailingControls}
              </View>
            </View>
          </ContextPanelHeaderToolbar>
          <View testID={props.testID} class="h-10 min-w-0 flex-row items-center gap-1 px-3">
            <View class="shrink-0">{identityControl()}</View>
            <View testID={part("actions")} class="min-w-0 flex-1 flex-row items-center">{branchControls(status)}</View>
            {pullRequestChip()}
            {upstreamPill(status)}
          </View>
        </>
      );
    }
    return (
      <View testID={props.testID} class="bg-transparent px-3 py-2">
        <View class="min-w-0 flex-row items-center justify-between gap-2">
          {branchControls(status)}
          <View class="shrink-0 flex-row items-center gap-1">{identityControl()}</View>
        </View>
        <View testID={part("actions")} class="mt-3 h-8 min-w-0 flex-row items-center gap-2">
          {pullRequestChip()}
          <View class="min-w-0 flex-1" />
          {upstreamPill(status)}
          <SpaceApplyButton directory={props.directory} />
          {repositoryViews()}
          {syncButtons(status)}
        </View>
      </View>
    );
  };
}
