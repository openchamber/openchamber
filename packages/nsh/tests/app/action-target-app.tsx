import "../../src/host/install";

import { Storage, View, cleanup, host, mount, signal } from "nsh";

import type { SourceControlMutationReceipt } from "@/lib/source-control/types";
import type { TrackerMappingResult } from "@/lib/trackers/types";

import { BranchPullRequestPreview } from "../../src/ui/branch-pull-request-preview";
import {
  branchPreviewContext, branchPreviewDetail, branchPreviewDirectory, branchPreviewReference, branchPreviewRequest, branchPreviewStack,
} from "../../src/ui/branch-pull-request-preview.states";
import { ReferenceComments } from "../../src/ui/reference-comments";
import { REFERENCE_NOW, referenceCommentsStates } from "../../src/ui/reference-comments.states";
import { ReviewSubmitForm } from "../../src/ui/review-submit-button";
import { reviewSubmitDescriptors, reviewSubmitStates } from "../../src/ui/review-submit-button.states";
import { SourceBoardActions } from "../../src/ui/source-board-actions";
import { sourceBoardActionsStates, sourceBoardCapabilitiesOf, sourceBoardContextOf, sourceBoardDescriptorOf } from "../../src/ui/source-board-actions.states";
import { SourceBoardLabels } from "../../src/ui/source-board-meta-editors";
import { metaContext, metaDescriptor, metaSourceControl, sourceBoardMetaEditorsStates } from "../../src/ui/source-board-meta-editors.states";
import { SourceBoardReply } from "../../src/ui/source-board-reply";
import { sourceBoardContext, sourceBoardDescriptors, sourceBoardReplyStates } from "../../src/ui/source-board-reply.states";
import { TrackerProjectMapping } from "../../src/ui/tracker-project-mapping";
import { trackerMappingProjects, trackerProjectMappingStates } from "../../src/ui/tracker-project-mapping.states";
import { bridgeI18n } from "../../src/state/i18n-bridge";
import { ACTION_TARGET_LOG } from "./action-target-keys";

const shown = signal("first");
const entries: string[] = [];
const log = (entry: string) => {
  entries.push(entry);
  void Storage.setItem(ACTION_TARGET_LOG, JSON.stringify(entries));
};
let release = () => {};
const held = () => new Promise<void>((resolve) => { release = resolve; });
const receipt = <T,>(result: T): SourceControlMutationReceipt<T> => ({
  status: "succeeded",
  actor: { provider: "github", instance: "github.com", providerAccountId: "1" },
  target: { repositoryId: "repository-1", bindingRevision: 1, primaryRemote: "origin", project: { id: "acme/app", owner: "acme", name: "app" } },
  replayed: false,
  result,
});
const named = <T extends { id: string }>(states: readonly T[], id: string): T => {
  const state = states.find((entry) => entry.id === id);
  if (!state) throw new Error(`No state ${id}`);
  return state;
};
const noop = () => undefined;

function Reply() {
  const { reference } = named(sourceBoardReplyStates, "source-board-reply-pull");
  const refuse = () => Promise.reject(new Error("not used"));
  return (
    <SourceBoardReply testID="unit" reference={{ ...reference, number: shown() === "first" ? 7 : 8 }} context={sourceBoardContext("github")}
      onRefresh={shown() === "first" ? () => log("refresh first") : () => log("refresh second")}
      descriptor={sourceBoardDescriptors.find((descriptor) => descriptor.id === "github")}
      sourceControl={{
        changeRequestComment: refuse, discussionComment: refuse, issueComment: refuse, changeRequestStartThread: refuse,
        changeRequestReview: async (input) => {
          log(`review ${input.target.number}`);
          await held();
          return receipt({ commented: false });
        },
      }} />
  );
}

function Merge() {
  const state = named(sourceBoardActionsStates, "board-queue");
  return (
    <SourceBoardActions testID="unit" item={state.item} project={null} context={sourceBoardContextOf("unit", "github")} worktreeAvailable={false}
      onStartWorktree={noop} capabilities={sourceBoardCapabilitiesOf("github", { mergeMethods: ["squash"] })}
      liveMerge={{ state: "open", isInMergeQueue: true, mergeQueueEntry: { position: 3 }, autoMergeRequest: null }}
      onChanged={shown() === "first" ? () => log("refresh first") : () => log("refresh second")}
      runtime={{
        descriptor: sourceBoardDescriptorOf,
        sourceControl: {
          changeRequestMerge: async () => {
            log("cancel");
            await held();
            return receipt({ merged: false });
          },
          changeRequestUpdateBranch: async () => receipt({}),
          changeRequestRebase: async () => receipt({}),
          changeRequestSetState: async (input) => receipt({ state: input.state }),
          issueSetState: async (input) => receipt({ state: input.state }),
          discussionSetState: async (input) => receipt({ state: input.state }),
          changeRequestDraft: async () => receipt({ draft: true }),
          changeRequestReady: async () => receipt({ ready: true }),
        },
      }} />
  );
}

function Labels() {
  const state = named(sourceBoardMetaEditorsStates, "source-board-meta-editors-labels-none");
  if (state.kind !== "labels") return null;
  const sourceControl = metaSourceControl(noop);
  return (
    <SourceBoardLabels testID="unit" reference={state.reference} context={metaContext} descriptor={metaDescriptor}
      sourceControl={{
        ...sourceControl,
        issueSetLabels: async (payload) => {
          log(`labels ${payload.labels.join()}`);
          await held();
          return sourceControl.issueSetLabels(payload);
        },
      }}
      onWritten={shown() === "first" ? () => log("written first") : () => log("written second")}
      onChanged={shown() === "first" ? () => log("refresh first") : () => log("refresh second")} />
  );
}

function Discard() {
  const state = named(reviewSubmitStates, "review-form-verdict");
  const done = () => Promise.resolve(true);
  const review = (name: string) => ({
    ...state.review, fileComments: true, addComment: done, updateComment: done, deleteComment: done, attachThread: noop, submit: done,
    discard: async () => {
      log(`discard ${name}`);
      return true;
    },
  });
  const first = review("first");
  const second = review("second");
  return (
    <ReviewSubmitForm testID="unit" review={shown() === "first" ? first : second} provider={state.provider}
      descriptor={reviewSubmitDescriptors.find((descriptor) => descriptor.id === state.provider)}
      onDone={shown() === "first" ? () => log("done first") : () => log("done second")} />
  );
}

function Threads() {
  const state = named(referenceCommentsStates, "comments-actions");
  const copy = state.entries.map((entry) => ("thread" in entry && entry.thread ? { ...entry, thread: { ...entry.thread } } : entry));
  const refuse = () => Promise.resolve(false);
  return (
    <ReferenceComments testID="unit" entries={shown() === "first" ? state.entries : copy} now={REFERENCE_NOW} openLink={noop}
      threadActions={{
        reply: refuse, setAnswer: refuse,
        setResolved: async (threadId) => {
          log(`resolve ${threadId}`);
          await held();
          return true;
        },
      }} />
  );
}

function Mapping() {
  const { result } = named(trackerProjectMappingStates, "tracker-project-mapping-no-default");
  const read = result === "fail" ? { connected: false } as const : result;
  const none: TrackerMappingResult = { connected: true, defaultProjectPath: null, containers: [] };
  return (
    <TrackerProjectMapping testID="unit" providerId={shown()} provider="Linear" accountId="account" projects={trackerMappingProjects}
      trackers={{
        mappingGet: async (provider) => (provider === "first" ? read : none),
        mappingSet: async (provider, mapping) => {
          log(`save ${provider}`);
          await held();
          return { connected: true, defaultProjectPath: mapping.defaultProjectPath, containers: read.connected ? read.containers : [] };
        },
      }}
      onSaveStateChange={shown() === "first" ? (state) => log(`${state} first`) : (state) => log(`${state} second`)} />
  );
}

function Preview() {
  return (
    <View class="h-[640px] w-[560px]">
      <BranchPullRequestPreview testID="unit" directory={branchPreviewDirectory("ready")} context={branchPreviewContext("ready")}
        changeRequest={branchPreviewRequest("ready")} reference={branchPreviewReference("ready")} statusStack={branchPreviewStack}
        detail={{ status: "ready", value: branchPreviewDetail("ready") }} now={REFERENCE_NOW}
        onChanged={shown() === "first" ? async () => log("refresh first") : async () => log("refresh second")}
        refreshProviderReads={async () => {
          log("provider");
          await held();
        }} />
    </View>
  );
}

const units = { reply: Reply, merge: Merge, labels: Labels, discard: Discard, threads: Threads, mapping: Mapping, preview: Preview };

bridgeI18n();

mount(() => {
  const unit = Object.entries(units).find(([name]) => name === host.params.unit);
  if (!unit) throw new Error(`No unit ${host.params.unit}`);
  const [, Unit] = unit;
  cleanup(host.on("switch", () => { shown.set("second"); }));
  cleanup(host.on("release", () => { release(); }));
  return <View class="h-full w-full p-4"><Unit /></View>;
});
