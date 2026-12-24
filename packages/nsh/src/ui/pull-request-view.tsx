import { computed, Text, untracked, View } from "nsh";

import type { GitStatus } from "@/lib/api/types";
import { changeRequestCopy } from "@/lib/source-control/changeRequestCopy";
import type { ChangeRequestTerm } from "@/lib/source-control/providers/descriptor";
import type { NestedRepoDiscovery } from "@/stores/nestedRepoDiscovery";

import { t } from "../lib/i18n";
import { GitRepositoryUnreadableState } from "./git-repository-unreadable-state";
import { Icon } from "./icon";
import { NestedRepoPicker } from "./nested-repo-picker";
import { NestedRepoResolutionStates } from "./nested-repo-resolution-states";
import { PullRequestSection } from "./pull-request-section";

export type PullRequestViewProps = {
  currentDirectory?: string | null;
  gitDirectory?: string | null;
  rootIsGitRepo?: boolean | null;
  isGitRepo?: boolean | null;
  nestedRepos?: NestedRepoDiscovery;
  repositoryOptions?: string[] | null;
  unreadable?: { directory: string; message: string } | null;
  status?: Pick<GitStatus, "current" | "tracking" | "ahead"> | null;
  baseBranch?: string;
  remoteBranches?: string[];
  changeRequestTerm?: ChangeRequestTerm;
  ensureNestedRepos?: (directory: string, options: { force: true }) => void;
  selectNestedRepo?: (root: string, repository: string) => void;
  sectionProps?: Partial<Parameters<typeof PullRequestSection>[0]>;
  resolutionProps?: Partial<Parameters<typeof NestedRepoResolutionStates>[0]>;
  unreadableProps?: Partial<Parameters<typeof GitRepositoryUnreadableState>[0]>;
  testID?: string;
};

export function PullRequestView(props: PullRequestViewProps) {
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const empty = () => {
    const term = props.changeRequestTerm ?? "pullRequest";
    return (
      <View testID={props.testID} class="h-full flex-col items-center justify-center gap-3 p-6">
        <Icon name="git-pull-request" class="size-12 text-muted-foreground/50" />
        <Text testID={id("title")} class="text-center text-[14px] leading-[20px] text-foreground max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]">{t(changeRequestCopy("gitView.pullRequest.title", term), {})}</Text>
        <Text testID={id("hint")} class="max-w-sm text-center text-[12px] leading-[17px] text-muted-foreground max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]">{t(changeRequestCopy("gitView.pullRequest.createHint", term), {})}</Text>
      </View>
    );
  };
  const mode = computed(() => {
    if (!props.currentDirectory) return "empty";
    if (props.unreadable) return "unreadable";
    if (props.rootIsGitRepo === false && props.isGitRepo !== true) return "nested";
    return props.status?.current ? "section" : "empty";
  });
  const root = () => props.currentDirectory ?? "";
  const section = () => (
    <View testID={props.testID} class="h-full min-h-0 flex-col">
      {props.repositoryOptions ? (
        <View testID={id("picker-row")} class="shrink-0 flex-row items-center border-b border-edge px-4 py-2">
          <NestedRepoPicker
            testID={id("picker")}
            repositories={props.repositoryOptions}
            selectedRepository={props.gitDirectory ?? null}
            onSelectRepository={(repository: string) => props.selectNestedRepo?.(root(), repository)}
            repositoryRoot={root()}
          />
        </View>
      ) : null}
      <View class="min-h-0 flex-1">
        <PullRequestSection
          {...props.sectionProps}
          testID={id("section")}
          scrollerID={id("scroller")}
          directory={props.gitDirectory ?? root()}
          branch={props.status?.current ?? ""}
          baseBranch={props.baseBranch ?? ""}
          trackingBranch={props.status?.tracking ?? undefined}
          ahead={props.status?.ahead}
          remoteBranches={props.remoteBranches ?? []}
        />
      </View>
    </View>
  );
  return () => {
    switch (mode()) {
      case "empty": return empty();
      case "unreadable": return props.unreadable ? <GitRepositoryUnreadableState {...props.unreadableProps} {...props.unreadable} testID={props.testID} /> : null;
      case "nested": return (
        <NestedRepoResolutionStates
          {...props.resolutionProps}
          testID={props.testID}
          root={root()}
          rootIsGitRepo={props.rootIsGitRepo ?? null}
          resolvedIsGitRepo={props.isGitRepo ?? null}
          nestedRepos={props.nestedRepos}
          onRetryDiscovery={() => props.ensureNestedRepos?.(root(), { force: true })}
        />
      );
      case "section": return untracked(section);
    }
  };
}
