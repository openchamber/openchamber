import { Text, View } from "nsh";

import type { SourceControlMutationReceipt, SourceControlResolvedMutationTarget } from "@/lib/source-control/types";

import { Button } from "../../src/ui/button";
import { DropdownMenu } from "../../src/ui/dropdown-menu/dropdown-menu";
import { Icon } from "../../src/ui/icon";
import {
  SourceBoardActions,
  SourceBoardPullLinks,
  SourceBoardReviewDraft,
  SourceBoardStateMenuItems,
} from "../../src/ui/source-board-actions";
import type { SourceBoardLiveMerge, SourceBoardRuntime } from "../../src/ui/source-board-actions";
import {
  sourceBoardActionsStates,
  sourceBoardCapabilitiesOf,
  sourceBoardContextOf,
  sourceBoardDescriptorOf,
  sourceBoardDiffServing,
  sourceBoardPullLinksStates,
  sourceBoardReviewDraftStates,
  sourceBoardStateMenuStates,
} from "../../src/ui/source-board-actions.states";
import type { SourceBoardActionsLiveMerge, SourceBoardCapabilities } from "../../src/ui/source-board-actions.states";
import { probe } from "../probe";

const resolved: SourceControlResolvedMutationTarget = {
  repositoryId: "repository-1",
  bindingRevision: 1,
  primaryRemote: "origin",
  project: { id: "example/app", owner: "example", name: "app" },
};

const receipt = <T,>(result: T): Promise<SourceControlMutationReceipt<T>> =>
  Promise.resolve({
    status: "succeeded",
    actor: { provider: "github", instance: "github.com", providerAccountId: "1" },
    target: resolved,
    replayed: false,
    result,
  });

const runtimeOf = (id: string): SourceBoardRuntime => ({
  descriptor: sourceBoardDescriptorOf,
  newMutationKey: () => `${id}-key`,
  notify: {
    success: (title) => probe(`${id}:success:${title}`)(),
    message: (title) => probe(`${id}:message:${title}`)(),
    error: (title) => probe(`${id}:error:${title}`)(),
  },
  celebrate: (volleys) => probe(`${id}:celebrate:${volleys}`)(),
  rememberMergeMethod: (method) => probe(`${id}:remember:${method}`)(),
  attachToComposer: (selection, target) =>
    probe(`${id}:attach:${target.kind}:${selection.source === "repository" ? selection.reference.number : selection.source}`)(),
  sourceControl: {
    changeRequestMerge: (input) => {
      probe(`${id}:merge:${input.method}:${input.target.number}${input.cancel ? ":cancel" : ""}`)();
      return receipt({ merged: true });
    },
    changeRequestUpdateBranch: (input) => {
      probe(`${id}:update:${input.target.number}:${input.target.base}`)();
      return receipt({});
    },
    changeRequestRebase: (input) => {
      probe(`${id}:rebase:${input.target.number}:${input.target.base}`)();
      return receipt({});
    },
    changeRequestSetState: (input) => {
      probe(`${id}:pull-state:${input.state}:${input.target.number}`)();
      return receipt({ state: input.state });
    },
    issueSetState: (input) => {
      probe(`${id}:issue-state:${input.state}:${input.reason ?? "none"}:${input.target.number}`)();
      return receipt({ state: input.state });
    },
    discussionSetState: (input) => {
      probe(`${id}:discussion-state:${input.state}:${input.state === "closed" ? input.reason : "none"}:${input.target.number}`)();
      return receipt({ state: input.state });
    },
    changeRequestDraft: (input) => {
      probe(`${id}:draft:${input.target.number}`)();
      return receipt({ draft: true });
    },
    changeRequestReady: (input) => {
      probe(`${id}:ready:${input.target.number}`)();
      return receipt({ ready: true });
    },
  },
});

const liveMergeOf = (live: SourceBoardActionsLiveMerge | undefined): SourceBoardLiveMerge | null =>
  live
    ? {
        state: "open",
        isInMergeQueue: live.isInMergeQueue ?? false,
        mergeQueueEntry: live.position != null ? { position: live.position } : null,
        autoMergeRequest: live.autoMerge ? { enabledAt: "2026-01-01T00:00:00Z", mergeMethod: "squash" } : null,
      }
    : null;

const capabilitiesOf = (provider: string, capabilities: SourceBoardCapabilities | undefined) =>
  capabilities ? sourceBoardCapabilitiesOf(provider, capabilities) : null;

const providerOf = (item: (typeof sourceBoardActionsStates)[number]["item"]) => (item.source === "repository" ? item.reference.provider : "github");

const project = { id: "project-app", path: "/work/app" };

export function SourceBoardActionsFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {sourceBoardActionsStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <SourceBoardActions
            testID={state.id}
            item={state.item}
            project={state.project}
            context={state.context ? sourceBoardContextOf(state.id, providerOf(state.item)) : null}
            worktreeAvailable={state.worktreeAvailable}
            onStartWorktree={(project) => probe(`${state.id}:worktree:${project.id}`)()}
            onChanged={probe(`${state.id}:changed`)}
            onStartOnTop={state.stackOnTop ? (pull) => probe(`${state.id}:on-top:${pull.number}`)() : undefined}
            startIn={state.startIn ? <Text testID={`${state.id}-start-in`} class="text-[12.5px] leading-[18px] text-muted-foreground">main</Text> : undefined}
            stack={state.stack ?? null}
            submitRequirements={state.submitRequirements}
            submitRequirementsUnreadable={state.submitRequirementsUnreadable}
            mergeable={state.mergeable ?? null}
            branchWriteAccess={state.branchWriteAccess}
            runtime={runtimeOf(state.id)}
            busy={state.busy ?? null}
            liveMerge={liveMergeOf(state.liveMerge)}
            capabilities={capabilitiesOf(providerOf(state.item), state.capabilities)}
          />
        </View>
      ))}
      {sourceBoardStateMenuStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <DropdownMenu
            testID={`${state.id}-menu`}
            align="start"
            contentClass="w-56"
            trigger={
              <Button testID={`${state.id}-trigger`} size="sm" variant="outline" accessibilityLabel={state.id}>
                <Icon name="more-2" class="size-3.5" />
              </Button>
            }
          >
            <SourceBoardStateMenuItems
              testID={`${state.id}-item`}
              item={state.item}
              context={sourceBoardContextOf(state.id, providerOf(state.item))}
              writeAccess={state.writeAccess}
              onChanged={probe(`${state.id}:changed`)}
              runtime={runtimeOf(state.id)}
              capabilities={capabilitiesOf(providerOf(state.item), state.capabilities)}
            />
          </DropdownMenu>
        </View>
      ))}
      {sourceBoardPullLinksStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <SourceBoardPullLinks
            testID={state.id}
            pull={state.pull}
            project={project}
            repository={null}
            context={sourceBoardContextOf(state.id, state.pull.provider)}
            projectOwnsDirectory={() => false}
            currentDirectory={undefined}
            diffServing={sourceBoardDiffServing(state.pull.provider)}
            mobile={state.mobile}
            openPull={(surface) => probe(`${state.id}:open:${surface}`)()}
          />
        </View>
      ))}
      {sourceBoardReviewDraftStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <SourceBoardReviewDraft
            testID={state.id}
            pull={state.pull}
            project={project}
            repository={null}
            context={sourceBoardContextOf(state.id, state.pull.provider)}
            projectOwnsDirectory={() => false}
            currentDirectory={undefined}
            draftCount={state.draftAuthors.length}
            draftAuthor={state.draftAuthors[0] ?? null}
            openPull={(surface) => probe(`${state.id}:open:${surface}`)()}
          />
        </View>
      ))}
    </View>
  );
}
