import { computed, signal, Text, untracked, View } from "nsh";
import type { JSX, ViewProps } from "nsh";
import type { ComponentProps } from "react";

import type { RepositoryConfigurationDialog as ReactRepositoryConfigurationDialog } from "@/components/sections/openchamber/SourceControlBindingSettings";
import type { ReviewFlowDialog as ReactReviewFlowDialog } from "@/components/session/ReviewFlowDialog";
import type { GitView as ReactGitView } from "@/components/views/GitView";
import type { CommitSection as ReactCommitSection } from "@/components/views/git/CommitSection";
import type { ConflictDialog as ReactConflictDialog } from "@/components/views/git/ConflictDialog";
import type { ContributorDestinationDialog as ReactContributorDestinationDialog } from "@/components/views/git/ContributorDestinationDialog";
import type { DirtyBranchSwitchDialog as ReactDirtyBranchSwitchDialog } from "@/components/views/git/DirtyBranchSwitchDialog";
import type { GitOperationStatus as ReactGitOperationStatus } from "@/components/views/git/GitOperationStatus";
import type { GitRepositoryUnreadableState as ReactGitRepositoryUnreadableState } from "@/components/views/git/GitRepositoryUnreadableState";
import type { InProgressOperationBanner as ReactInProgressOperationBanner } from "@/components/views/git/InProgressOperationBanner";
import type { IntegrateCommitsDialog as ReactIntegrateCommitsDialog } from "@/components/views/git/IntegrateCommitsDialog";
import type { NestedRepoResolutionStates as ReactNestedRepoResolutionStates } from "@/components/views/git/NestedRepoResolutionStates";
import type { PublishDialog as ReactPublishDialog } from "@/components/views/git/PublishDialog";
import type { RepositoryPickList as ReactRepositoryPickList } from "@/components/views/git/RepositoryRows";
import type { StashDialog as ReactStashDialog } from "@/components/views/git/StashDialog";
import type { StashesDialog as ReactStashesDialog } from "@/components/views/git/StashesDialog";
import { rankByQuery } from "@/lib/search/fuzzySearch";

import { t } from "../lib/i18n";
import { BranchIntegrationSection } from "./branch-integration-section";
import { Button } from "./button";
import { Command } from "./command";
import { CommitSection } from "./commit-section";
import { ConflictDialog } from "./conflict-dialog";
import { ContributorDestinationDialog } from "./contributor-destination-dialog";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "./dialog/dialog";
import { DirtyBranchSwitchDialog } from "./dirty-branch-switch-dialog";
import { GitEmptyState } from "./git-empty-state";
import { GitHeader } from "./git-header";
import type { GitHeaderProps } from "./git-header";
import { GitOperationStatus } from "./git-operation-status";
import { GitRepositoryUnreadableState } from "./git-repository-unreadable-state";
import { InProgressOperationBanner } from "./in-progress-operation-banner";
import { IntegrateCommitsDialog } from "./integrate-commits-dialog";
import { liveProps, whileShown } from "./live-props";
import { NestedRepoResolutionStates } from "./nested-repo-resolution-states";
import { PaneDialogs } from "./pane-dialogs";
import { PublishDialog } from "./publish-dialog";
import { RepositoryPickList } from "./repository-rows";
import { RepositoryConfigurationDialog } from "./source-control-binding-settings";
import { ReviewFlowDialog } from "./review-flow-dialog";
import { SpacePreparing } from "./space-preparing";
import { Spinner } from "./spinner";
import { StashDialog } from "./stash-dialog";
import { StashesDialog } from "./stashes-dialog";
import { UnifiedReviewScopeView } from "./unified-review-scope-view";
import { UnifiedWorkingChangesBody } from "./unified-working-changes-body";

const LABEL = "text-[13.5px] leading-[20px]";
const META = "text-[12px] leading-[17px]";

type GitmojiEntry = { emoji: string; code: string; description: string };
type GitmojiPickerState = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  entries: readonly GitmojiEntry[];
  onSelect: (emoji: string, code: string) => void;
};

type ReadyScope =
  | {
    kind: "working";
    header: GitHeaderProps;
    operationStatus?: ComponentProps<typeof ReactGitOperationStatus>;
    inProgressOperation?: ComponentProps<typeof ReactInProgressOperationBanner>;
    workingChanges?: Omit<Parameters<typeof UnifiedWorkingChangesBody>[0], "commitSlot" | "emptySlot" | "visible">;
    commit?: ComponentProps<typeof ReactCommitSection>;
    onOpenStashes: () => void;
  }
  | {
    kind: "review";
    props: Omit<Parameters<typeof UnifiedReviewScopeView>[0], "visible">;
  };

type GitViewReadyState = {
  kind: "ready";
  scope: ReadyScope;
  repositoryConfiguration?: ComponentProps<typeof ReactRepositoryConfigurationDialog>;
  reviewFlow?: ComponentProps<typeof ReactReviewFlowDialog>;
  updateBranch?: {
    open: boolean;
    currentBranch: string;
    operating: boolean;
    onOpenChange: (open: boolean) => void;
    integration?: Parameters<typeof BranchIntegrationSection>[0];
  };
  integrateCommits?: ComponentProps<typeof ReactIntegrateCommitsDialog>;
  stashes?: ComponentProps<typeof ReactStashesDialog>;
  gitmojiPicker?: GitmojiPickerState;
  publish?: ComponentProps<typeof ReactPublishDialog>;
  publishConfirmation?: JSX.Element;
  contributorDestination?: ComponentProps<typeof ReactContributorDestinationDialog>;
  conflict?: ComponentProps<typeof ReactConflictDialog>;
  dirtyBranchSwitch?: ComponentProps<typeof ReactDirtyBranchSwitchDialog>;
  stashRetry?: ComponentProps<typeof ReactStashDialog>;
};

export type GitViewState =
  | { kind: "preparing-space" }
  | { kind: "no-directory" }
  | { kind: "worktree-loading" }
  | { kind: "worktree-error"; onRetry: () => void }
  | { kind: "unreadable"; props: ComponentProps<typeof ReactGitRepositoryUnreadableState> }
  | { kind: "checking" }
  | { kind: "repository-picker"; props: ComponentProps<typeof ReactRepositoryPickList> }
  | {
    kind: "nested";
    props: Omit<ComponentProps<typeof ReactNestedRepoResolutionStates>, "emptyStateFooter">;
    worktreeFeaturesUnavailable?: boolean;
  }
  | GitViewReadyState;

export type GitViewProps = ComponentProps<typeof ReactGitView> & {
  view?: GitViewState;
  onLayout?: ViewProps["onLayout"];
  testID?: string;
};

function GitmojiPicker(props: GitmojiPickerState & { testID?: string }) {
  const query = signal("");
  const ranked = computed(() => rankByQuery(props.entries, query(), (entry) => [entry.code, entry.description, entry.emoji]));
  const select = (code: string) => {
    const entry = ranked().find((candidate) => candidate.code === code);
    if (!entry) return;
    props.onSelect(entry.emoji, entry.code);
    query.set("");
    props.onOpenChange(false);
  };

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent testID={props.testID} class="max-w-md overflow-hidden p-0">
        <DialogHeader class="px-4 pt-4">
          <DialogTitle>{t("gitView.gitmoji.title")}</DialogTitle>
        </DialogHeader>
        <Command
          testID={props.testID ? `${props.testID}-command` : undefined}
          class="h-[420px]"
          items={ranked().map((entry) => ({ id: entry.code, label: `${entry.emoji} ${entry.code} ${entry.description}` }))}
          placeholder={t("gitView.gitmoji.searchPlaceholder")}
          empty={t("gitView.gitmoji.empty")}
          query={query()}
          onQueryChange={query.set}
          onSelect={select}
          shouldFilter={false}
          autoFocus
          renderItem={(item) => {
            const entry = ranked().find((candidate) => candidate.code === item.id);
            return entry ? (
              <View class="flex-row items-center gap-2">
                <Text class="text-lg">{entry.emoji}</Text>
                <Text class={`${LABEL} text-foreground`}>{entry.code}</Text>
                <Text class={`${META} text-muted-foreground`}>{entry.description}</Text>
              </View>
            ) : null;
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

type WorkingScopeState = Extract<ReadyScope, { kind: "working" }>;

function WorkingScope(props: { scope: WorkingScopeState; visible: boolean }) {
  const hasChanges = computed(() => Boolean(props.scope.workingChanges));
  const hasCommit = computed(() => Boolean(props.scope.commit));
  const header = liveProps(() => props.scope.header);
  const commitSection = () => {
    const commit = hasCommit() ? untracked(() => props.scope.commit) : undefined;
    return commit ? <CommitSection {...liveProps(whileShown(commit, () => props.scope.commit))} /> : null;
  };
  return (
    <>
      <GitHeader {...header} />
      {props.scope.operationStatus ? <GitOperationStatus {...props.scope.operationStatus} className="mx-4 mt-3" /> : null}
      {props.scope.inProgressOperation ? <InProgressOperationBanner {...props.scope.inProgressOperation} /> : null}
      {() => {
        const changes = hasChanges() ? untracked(() => props.scope.workingChanges) : undefined;
        return changes ? (
          <UnifiedWorkingChangesBody
            {...liveProps(whileShown(changes, () => props.scope.workingChanges))}
            visible={props.visible}
            commitSlot={commitSection()}
            emptySlot={<GitEmptyState onOpenStashes={props.scope.onOpenStashes} />}
          />
        ) : (
          <View class="min-h-0 flex-1 overflow-hidden px-4 pb-4">
            <GitEmptyState onOpenStashes={props.scope.onOpenStashes} />
          </View>
        );
      }}
    </>
  );
}

function ReadyGitView(props: { view: GitViewReadyState; visible: boolean; testID?: string; onDiffScopeChange: GitViewProps["onDiffScopeChange"] }) {
  const branch = () => props.view.updateBranch;
  const integration = () => branch()?.integration;
  const working = computed(() => props.view.scope.kind === "working");
  const shownScope = () => {
    working();
    const initial = untracked(() => props.view.scope);
    if (initial.kind === "working") {
      const scope = whileShown<WorkingScopeState>(initial, () => props.view.scope.kind === "working" ? props.view.scope : null);
      return <WorkingScope scope={scope()} visible={props.visible} />;
    }
    const review = whileShown(initial.props, () => props.view.scope.kind === "review" ? props.view.scope.props : null);
    return (
      <UnifiedReviewScopeView
        {...liveProps(review)}
        visible={props.visible}
        onScopeChange={(scope: Parameters<NonNullable<GitViewProps["onDiffScopeChange"]>>[0], options?: { remember?: boolean }) => {
          review().onScopeChange(scope, options);
          props.onDiffScopeChange?.(scope);
        }}
      />
    );
  };
  return (
    <>
      {shownScope}
      <PaneDialogs>
        <If when={props.view.repositoryConfiguration}>{(state) => <RepositoryConfigurationDialog {...liveProps(state)} />}</If>
        <If when={props.view.reviewFlow}>{(state) => <ReviewFlowDialog {...liveProps(state)} />}</If>
        <If when={Boolean(branch())}>
          <Dialog open={branch()?.open ?? false} onOpenChange={(open) => {
            const update = branch();
            if (update && (open || !update.operating)) update.onOpenChange(open);
          }}>
            <DialogContent
              class="min-h-[416px] max-w-[672px]"
              accessibilityDescription={`${t("gitView.branch.updateDescriptionPrefix")} ${branch()?.currentBranch ?? ""}.`}
            >
              <DialogHeader>
                <DialogTitle>{t("gitView.branch.updateTitle")}</DialogTitle>
                <View class="items-center text-muted-foreground sm:items-start">
                  <Text class="text-[12.5px] leading-[18px]">
                    {t("gitView.branch.updateDescriptionPrefix")}{" "}<Text class="font-mono text-foreground">{branch()?.currentBranch ?? ""}</Text>.
                  </Text>
                </View>
              </DialogHeader>
              {() => {
                const section = integration();
                return section ? <BranchIntegrationSection {...section} mode="bare" /> : (
                  <Text class={`${META} text-muted-foreground`}>{t("gitView.branch.actionsUnavailable")}</Text>
                );
              }}
            </DialogContent>
          </Dialog>
        </If>
        <If when={props.view.integrateCommits}>{(state) => <IntegrateCommitsDialog {...liveProps(state)} />}</If>
        <If when={props.view.stashes}>{(state) => <StashesDialog {...liveProps(state)} />}</If>
        <If when={props.view.gitmojiPicker}>{(state) => <GitmojiPicker {...liveProps(state)} testID={props.testID ? `${props.testID}-gitmoji` : undefined} />}</If>
        <If when={props.view.publish}>{(state) => <PublishDialog {...liveProps(state)} />}</If>
        {props.view.publishConfirmation}
        <If when={props.view.contributorDestination}>{(state) => <ContributorDestinationDialog {...liveProps(state)} />}</If>
        <If when={props.view.conflict}>{(state) => <ConflictDialog {...liveProps(state)} />}</If>
        <If when={props.view.dirtyBranchSwitch}>{(state) => <DirtyBranchSwitchDialog {...liveProps(state)} />}</If>
        <If when={props.view.stashRetry}>{(state) => <StashDialog {...liveProps(state)} />}</If>
      </PaneDialogs>
    </>
  );
}

function GitViewContent(props: GitViewProps) {
  const ready = computed(() => props.view?.kind === "ready");
  return () => {
    const view = ready() ? untracked(() => props.view) : props.view;
    switch (view?.kind) {
      case "preparing-space":
        return <SpacePreparing />;
      case "worktree-loading":
      case "worktree-error":
        return (
          <View class="h-full items-center justify-center px-4 text-center">
            {view.kind === "worktree-loading" ? <Spinner class="mb-3 size-6 text-muted-foreground" /> : null}
            <Text class={`${LABEL} font-semibold text-foreground`}>
              {t(view.kind === "worktree-error" ? "gitView.toast.refreshRepositoryFailed" : "gitView.empty.worktreeSetupInProgress")}
            </Text>
            {view.kind === "worktree-loading" ? (
              <Text class={`${META} mt-1 text-muted-foreground`}>{t("gitView.empty.worktreeSetupDescription")}</Text>
            ) : (
              <Button
                testID={props.testID ? `${props.testID}-retry` : undefined}
                label={t("gitView.empty.retryDiscovery")}
                variant="outline"
                size="sm"
                class="mt-3"
                onPress={view.onRetry}
              />
            )}
          </View>
        );
      case "unreadable":
        return <GitRepositoryUnreadableState {...view.props} />;
      case "checking":
        return (
          <View class="h-full flex-row items-center justify-center gap-2 text-muted-foreground">
            <Spinner class="size-4" />
            <Text class={LABEL}>{t("gitView.loading.checkingRepository")}</Text>
          </View>
        );
      case "repository-picker":
        return <RepositoryPickList {...view.props} />;
      case "nested":
        return <NestedRepoResolutionStates
          {...view.props}
          emptyStateFooter={view.worktreeFeaturesUnavailable ? (
            <Text class={`${META} mt-2 text-muted-foreground`}>{t("gitView.empty.worktreeFeaturesUnavailable")}</Text>
          ) : undefined}
        />;
      case "ready": {
        const current = whileShown<GitViewReadyState>(view, () => props.view?.kind === "ready" ? props.view : null);
        return <ReadyGitView view={current()} visible={props.isActive} testID={props.testID} onDiffScopeChange={props.onDiffScopeChange} />;
      }
      default:
        return (
          <View class="h-full justify-center px-4 text-center">
            <Text class={`${LABEL} text-muted-foreground`}>{t("gitView.empty.selectSessionOrDirectory")}</Text>
          </View>
        );
    }
  };
}

export function GitView(props: GitViewProps) {
  return (
    <View
      testID={props.testID}
      onLayout={props.onLayout}
      class={`h-full w-full overflow-hidden ${props.view?.kind === "ready" ? "bg-background" : ""}`}
    >
      <GitViewContent {...props} />
    </View>
  );
}
