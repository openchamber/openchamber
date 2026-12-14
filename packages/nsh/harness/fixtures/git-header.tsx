import { host, platform, View } from "nsh";

import { t } from "../../src/lib/i18n";
import type { IdentityApplicability } from "@/lib/source-control/applyIdentity";

import { ContextPanelHeaderSlotProvider, createContextPanelHeaderSlot } from "../../src/ui/context-panel-header-slot";
import { GitHeader } from "../../src/ui/git-header";
import { GIT_HEADER_ATTENTION_KEY, GIT_HEADER_DIRECTORY, GIT_HEADER_PROVIDERS, gitHeaderApplicability, gitHeaderFrames } from "../../src/ui/git-header.states";
import type { GitHeaderState } from "../../src/ui/git-header.states";
import { probe } from "../probe";

const describeApplicability = (fit: IdentityApplicability) => {
  if (fit.applicable) return "";
  if (fit.reason === "host") return t("gitView.identity.unavailableHost", { host: fit.host });
  return t(fit.scheme === "ssh" ? "gitView.identity.unavailableNeedsSsh" : "gitView.identity.unavailableNeedsHttps");
};

function Case(props: { state: GitHeaderState }) {
  const s = props.state;
  const on = (name: string) => probe(`${s.id}-${name}`);
  return (
    <GitHeader
      testID={s.id}
      directory={s.directory ?? GIT_HEADER_DIRECTORY}
      isolated={s.isolated ?? false}
      deviceIsMobile={s.mobile ?? false}
      status={s.status}
      localBranches={["main", "feature/sidebar-badges"]}
      remoteBranches={["origin/main"]}
      branchInfo={undefined}
      syncAction={null}
      remotes={s.remotes ?? []}
      sourceControlProviders={GIT_HEADER_PROVIDERS}
      onOpenExternalUrl={(url) => probe(`${s.id}-open-url:${url}`)()}
      identityApplicability={gitHeaderApplicability(s)}
      describeIdentityApplicability={describeApplicability}
      reviewSubmitting={s.reviewSubmitting ?? false}
      onFetch={on("fetch")}
      onPull={on("pull")}
      onSync={on("sync")}
      onPublish={on("publish")}
      onChooseSyncTargets={on("targets")}
      onRemoveRemote={on("remove-remote")}
      removingRemoteName={null}
      onCheckoutBranch={on("checkout")}
      onCreateBranch={async () => on("create")()}
      activeIdentityProfile={s.activeIdentity}
      availableIdentities={s.identities}
      onSelectIdentity={on("identity")}
      isApplyingIdentity={s.applying ?? false}
      identityAttention={s.attention ? t(GIT_HEADER_ATTENTION_KEY) : null}
      onConfigureRepository={on("configure")}
      isWorktreeMode={s.worktree ?? false}
      onOpenStashes={s.menus ? on("stashes") : undefined}
      onOpenUpdateBranch={s.menus ? on("update") : undefined}
      onOpenReintegrateCommits={s.menus ? on("reintegrate") : undefined}
      onStartReview={s.menus ? on("review") : undefined}
      onOpenWalkthrough={s.menus ? on("walkthrough") : undefined}
      pullRequest={s.pullRequest ?? null}
      pullRequestProvider="github"
      prChecks={s.prChecks ?? null}
      pullRequestStack={s.pullRequestStack ?? null}
      onOpenPullRequest={on("open-pr")}
      repositoryName={s.repositoryName ?? null}
      repositoryOptions={s.repositoryOptions ?? null}
      repositoryRoot={GIT_HEADER_DIRECTORY}
      onSelectRepository={on("repository")}
    />
  );
}

function Panel(props: { state: GitHeaderState }) {
  const slot = createContextPanelHeaderSlot();
  return (
    <>
      <View testID={`${props.state.id}-slot`} class="h-10 min-w-0 flex-row items-stretch border-b border-edge-muted">{slot()}</View>
      <ContextPanelHeaderSlotProvider value={slot}>
        <Case state={props.state} />
      </ContextPanelHeaderSlotProvider>
    </>
  );
}

export function GitHeaderFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {gitHeaderFrames(String(host.params.state ?? "")).map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.panel && host.params.narrow === "true" ? 560 : state.width, direction: state.direction }}>
          {state.panel ? <Panel state={state} /> : <Case state={state} />}
        </View>
      ))}
    </View>
  );
}
