import { effect, openUrl, signal, Text, untracked, View } from "nsh";

import type { CachedValue } from "@/components/references/referenceCache";
import type { ReferenceCommentActions, ReferenceThreadActions } from "@/components/references/ReferenceComments";
import type { CommentAttachments } from "@/components/references/ReferenceCommentsSection";
import { branchWriteAllowed } from "@/components/references/referenceControls";
import { canChangeReferenceState, type ReferencePickerItem } from "@/components/references/referencePickerItems";
import { deleteRepositoryComment, updateRepositoryComment, type ItemCommentWriteAPI } from "@/components/sourceBoard/updateItemComment";
import { updateRepositoryItemText, type ItemTextWriteAPI } from "@/components/sourceBoard/updateItemText";
import type { ChangeRequestListStatus, CIRun, RepositoryReference, RepositoryReferenceDetail, SourceControlAPI, SourceControlReadContext, TrackerItem } from "@/lib/api/types";
import type { TrackedItem } from "@/lib/trackedItems/model";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { memo, select } from "../state/bind";
import { Button } from "./button";
import { ReferencePreview } from "./reference-preview";
import { SourceBoardActions, SourceBoardPullLinks, SourceBoardStateMenuItems } from "./source-board-actions";
import { SourceBoardChecksDialog } from "./source-board-checks-dialog";
import { SourceBoardAssignees, SourceBoardLabels, SourceBoardReviewerPicker } from "./source-board-meta-editors";
import { SourceBoardReply } from "./source-board-reply";
import { SourceBoardTrackerStatus } from "./source-board-tracker-status";
import { TrackerReply } from "./tracker-reply";

type TrackerRead = {
  kind: "tracker";
  item: TrackerItem;
  refresh: () => Promise<void>;
  refreshFromHost: () => Promise<void>;
  followed?: readonly TrackedItem[];
};

type RepositoryRead = {
  kind: "repository";
  reference: RepositoryReference;
  readDirectory: string;
  context: SourceControlReadContext | null;
  detail: CachedValue<RepositoryReferenceDetail>;
  pullStatus?: CachedValue<ChangeRequestListStatus | null>;
  refresh: () => Promise<void>;
  forgetPullStatus?: () => void;
  threadActions?: ReferenceThreadActions;
  commentAttachments?: CommentAttachments;
  attachFailedChecks?: (runs: CIRun[]) => void;
  followed?: readonly TrackedItem[];
};

export type TrackerItemRead =
  | { kind: "loading" }
  | { kind: "unavailable"; shouldFallBack?: boolean }
  | { kind: "failed"; message?: string; retry: () => void; shouldFallBack?: boolean }
  | TrackerRead
  | RepositoryRead;

export type TrackerItemViewProps = {
  url: string;
  directory: string;
  panelDirectory: string;
  tabId: string;
  foreign: boolean;
  visible: boolean;
  read?: TrackerItemRead;
  requested?: boolean;
  settleRequest?: () => void;
  revalidate?: (visible: boolean) => (() => void) | undefined;
  followItems?: (items: readonly TrackedItem[]) => (() => void) | undefined;
  openTrackerItem?: (url: string, directory: string | null) => void;
  openExternal?: (url: string) => void;
  sourceControl?: ItemCommentWriteAPI & ItemTextWriteAPI & Pick<SourceControlAPI, "refreshProviderReads">;
  now?: number;
  testID?: string;
};

const idle = { status: "idle" } as const;
const loading = { kind: "loading" } as const;
const noItems: readonly TrackedItem[] = [];
const noop = () => {};

function Status(props: { text: string; action?: string; onPress?: () => void; testID?: string }) {
  return (
    <View class="h-full min-h-0 items-center justify-center gap-3 p-6 text-muted-foreground">
      <Text testID={props.testID ? `${props.testID}-message` : undefined} class="text-center text-[12.5px] leading-[18px]">{props.text}</Text>
      {props.action ? <Button testID={props.testID ? `${props.testID}-action` : undefined} label={props.action} size="sm" variant="outline" onPress={props.onPress} /> : null}
    </View>
  );
}

const openHttp = (url: string) => {
  if (!URL.canParse(url)) return;
  const parsed = new URL(url);
  if (parsed.protocol === "https:" || parsed.protocol === "http:") void openUrl(parsed.href);
};

function TrackerWorkItem(props: { read: TrackerRead; view: TrackerItemViewProps }) {
  const item = (): ReferencePickerItem => ({ source: "tracker", provider: props.read.item.provider, item: props.read.item });
  const refresh = () => { void props.read.refresh(); };
  const refreshFromHost = () => props.read.refreshFromHost();
  return (
    <ReferencePreview
      testID={props.view.testID ? `${props.view.testID}-preview` : undefined}
      item={item()}
      directory={null}
      pullStatus={idle}
      trackerDetail={{ status: "ready", value: props.read.item }}
      repositoryDetail={idle}
      purpose="attach"
      pinned
      includeDiff={false}
      onIncludeDiffChange={noop}
      now={props.view.now ?? Date.now()}
      footer={<SourceBoardActions item={item()} project={null} context={null} onStartWorktree={noop} onChanged={refresh} worktreeAvailable={false} />}
      trackerStateControl={<SourceBoardTrackerStatus item={props.read.item} onChanged={refresh} />}
      reply={<TrackerReply item={props.read.item} onRefresh={() => void refreshFromHost()} />}
      onOpenTrackerItem={(child: TrackerItem) => props.view.openTrackerItem?.(child.url, null)}
      onRefresh={refreshFromHost}
    />
  );
}

function RepositoryItem(props: { read: RepositoryRead; view: TrackerItemViewProps }) {
  const activeProjectId = select(useProjectsStore, (state) => state.activeProjectId);
  const checksOpen = signal(false);
  const reference = () => props.read.reference;
  const pull = () => {
    const value = reference();
    return value.kind === "pull" ? value : null;
  };
  const item = (): ReferencePickerItem => ({ source: "repository", reference: reference() });
  const context = () => {
    const value = props.read.context;
    return value && reference().linked === true ? { ...value, linked: true as const } : value;
  };
  const writeContext = () => reference().linked === true || context()?.linked === true ? null : context();
  const writeAccess = () => {
    const detail = props.read.detail;
    return detail.status === "ready" ? detail.value.writeAccess : undefined;
  };
  const refresh = () => props.read.refresh();
  const refreshFromHost = async () => {
    const access = writeContext();
    const host = props.view.sourceControl;
    const ref = reference();
    if (access && host) {
      const item = { owner: ref.sourceRepo.owner, repo: ref.sourceRepo.repo, number: ref.number };
      await host.refreshProviderReads(access, { item }).catch(() => {});
      props.read.forgetPullStatus?.();
    }
    await refresh();
  };
  const edit = () => {
    const ref = reference();
    const write = writeContext();
    const host = props.view.sourceControl;
    if (!write || !host) return undefined;
    return async (text: { title: string; body: string }) => {
      await updateRepositoryItemText(host, write, ref, text);
      await refresh();
    };
  };
  const commentActions = (): ReferenceCommentActions | undefined => {
    const ref = reference();
    const write = writeContext();
    const host = props.view.sourceControl;
    if (!write || !host) return undefined;
    return {
      update: async (comment, body) => {
        if (!comment.id) return;
        await updateRepositoryComment(host, write, ref, { id: comment.id }, body);
        await refresh();
      },
      remove: async (comment) => {
        if (!comment.id) return;
        await deleteRepositoryComment(host, write, ref, { id: comment.id });
        await refresh();
      },
    };
  };
  return () => {
    const ref = reference();
    const change = pull();
    const readContext = context();
    const write = writeContext();
    const detail = props.read.detail;
    const readDirectory = props.read.readDirectory;
    const stack = detail.status === "ready" ? detail.value.pull?.stack ?? null : null;
    return (
      <>
        <ReferencePreview
          testID={props.view.testID ? `${props.view.testID}-preview` : undefined}
          item={item()}
          directory={readDirectory}
          pullStatus={change ? props.read.pullStatus ?? idle : idle}
          trackerDetail={idle}
          repositoryDetail={detail}
          purpose="attach"
          pinned
          includeDiff={false}
          onIncludeDiffChange={noop}
          now={props.view.now ?? Date.now()}
          footer={<SourceBoardActions item={item()} project={null} context={readContext} onStartWorktree={noop} onChanged={refresh} worktreeAvailable={false} stack={stack} branchWriteAccess={branchWriteAllowed(detail)} />}
          onOpenStackLayer={(layer: { url: string }) => props.view.openTrackerItem?.(layer.url, props.view.directory)}
          onOpenChecks={change && readContext ? () => checksOpen.set(true) : undefined}
          onRefresh={readContext ? refreshFromHost : undefined}
          onSaveText={edit()}
          threadActions={write ? props.read.threadActions : undefined}
          commentActions={commentActions()}
          stateMenu={write && canChangeReferenceState(ref, detail) ? (
            <SourceBoardStateMenuItems item={item()} context={write} writeAccess={writeAccess()} onChanged={() => void refresh()} />
          ) : undefined}
          commentAttachments={props.read.commentAttachments}
          labelsControl={write ? <SourceBoardLabels reference={ref} context={write} onChanged={refresh} /> : undefined}
          assigneesControl={ref.kind === "issue" && write ? <SourceBoardAssignees issue={ref} detail={detail} writeAccess={writeAccess()} context={write} onChanged={refresh} /> : undefined}
          reviewersControl={change && write ? <SourceBoardReviewerPicker pull={change} detail={detail} context={write} onChanged={refresh} /> : undefined}
          reply={write ? <SourceBoardReply reference={ref} context={write} onRefresh={refresh} /> : undefined}
          pullLinks={change && readContext ? (
            <SourceBoardPullLinks
              pull={change}
              project={{ id: activeProjectId() ?? "", path: props.view.directory }}
              repository={readDirectory}
              context={readContext}
              projectOwnsDirectory={() => !props.view.foreign}
              currentDirectory={props.view.panelDirectory}
              writeAccess={writeAccess()}
            />
          ) : null}
        />
        {change && readContext ? (
          <SourceBoardChecksDialog
            pull={change} context={readContext} open={checksOpen()} onOpenChange={(next: boolean) => checksOpen.set(next)}
            onAttachFailed={props.read.attachFailedChecks}
          />
        ) : null}
      </>
    );
  };
}

export function TrackerItemView(props: TrackerItemViewProps) {
  const read = () => props.read ?? loading;
  const open = () => (props.openExternal ?? openHttp)(props.url);
  const ready = memo(() => read().kind === "tracker" || read().kind === "repository");
  const unavailable = memo(() => {
    const current = read();
    return (current.kind === "unavailable" || current.kind === "failed") && current.shouldFallBack === true;
  });
  effect(() => props.revalidate?.(props.visible));
  effect(() => {
    const current = read();
    const followed = props.visible && (current.kind === "tracker" || current.kind === "repository") ? current.followed ?? noItems : noItems;
    return props.followItems?.(followed);
  });
  effect(() => {
    if (ready()) untracked(() => props.settleRequest?.());
  });
  effect(() => {
    if (!props.requested || !unavailable()) return;
    untracked(() => {
      open();
      useUIStore.getState().closeContextPanelTab(props.panelDirectory, props.tabId);
    });
  });
  const content = () => {
    const current = read();
    switch (current.kind) {
      case "tracker": return <TrackerWorkItem read={current} view={props} />;
      case "repository": return <RepositoryItem read={current} view={props} />;
      case "loading": return <Status testID={props.testID} text={t("common.loading")} />;
      case "failed": return <Status testID={props.testID} text={current.message || t("contextPanel.tracker.loadFailed")} action={t("references.picker.actions.retry")} onPress={current.retry} />;
      case "unavailable": return <Status testID={props.testID} text={t("contextPanel.tracker.unavailable")} action={t("contextPanel.preview.actions.openExternal")} onPress={open} />;
    }
  };
  return <View testID={props.testID} class="h-full min-h-0">{content()}</View>;
}
