import * as React from "react";

import { useRepositoryReadContext, useRepositoryReferenceProvider, useRepositorySourceStatus } from "@/components/references/referenceSources";
import { useReferenceBrowser } from "@/components/references/useReferenceBrowser";
import { useGuestAttachItems } from "@/hooks/useGuestSurfaces";
import { useRuntimeAPIs } from "@/hooks/useRuntimeAPIs";
import { guestWorktreeBranch } from "@/lib/guests/start-session";
import { getWorktreeCreateCommand } from "@/lib/openchamberConfig";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { resolveWorktreeSetupCommands } from "@/lib/sharedTrustConfirmation";
import { useSourceControlDescriptorOf, useSourceControlProvider } from "@/lib/source-control/providers/registry";
import { useTrackerSources } from "@/lib/trackers/sources";
import { waitForWorktreeBootstrap } from "@/lib/worktrees/worktreeBootstrap";
import { createWorktreeWithDefaults } from "@/lib/worktrees/worktreeCreate";
import { validateWorktreeCreate } from "@/lib/worktrees/worktreeManager";
import { getRootBranch } from "@/lib/worktrees/worktreeStatus";
import { useGitBranches, useGitBranchesFetchedAt, useGitLoadingBranches, useGitStore } from "@/stores/useGitStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";
import { useInputStore } from "@/sync/input-store";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { useHook } from "../../state/hooks/use-hook";
import { NewWorktreeDialog } from "../../ui/new-worktree-dialog";
import type { NewWorktreeDialogProps, NewWorktreeHost } from "../../ui/new-worktree-dialog";
import { ReferencePickerDialog } from "../../ui/reference-picker-dialog";
import type { ReferencePickerDialogProps } from "../../ui/reference-picker-dialog";
import { liveProps } from "../live-props";
import { nativeReferenceBrowser } from "../shell/source-board-body";
import { attachBoardReference } from "../shell/source-item";

export type NewWorktreeDialogHostProps = Pick<NewWorktreeDialogProps,
  "open" | "project" | "initialSelection" | "initialSourceBranch" | "onOpenChange" | "onWorktreeCreated" | "testID"
>;

function useWorktreeSources({ open, project: requested, initialSourceBranch }: NewWorktreeDialogHostProps) {
  const activeProject = useProjectsStore((state) => state.getActiveProject());
  const project = requested ?? activeProject ?? undefined;
  const runtime = useRuntimeAPIs();
  const { git, sourceControl, trackers } = runtime;
  const directory = open ? project?.path ?? null : null;
  const projectId = open ? project?.id : undefined;
  const branches = useGitBranches(directory);
  const branchesFetchedAt = useGitBranchesFetchedAt(directory);
  const isLoadingBranches = useGitLoadingBranches(directory);
  const repositoryContext = useRepositoryReadContext(directory);
  const repositoryReady = useRepositorySourceStatus(directory) === "ready";
  const repositoryDescriptor = useSourceControlProvider(useRepositoryReferenceProvider(directory));
  const descriptorOf = useSourceControlDescriptorOf();
  const trackerSources = useTrackerSources();
  const guestAttachItems = useGuestAttachItems([directory]);
  const [options, setOptions] = React.useState<{ directory: string; projectId: string; usesCreateCommand: boolean } | null>(null);
  const [root, setRoot] = React.useState<{ directory: string; branch: string | null } | null>(null);
  React.useEffect(() => {
    setOptions(null);
    if (!directory || !projectId) return;
    let cancelled = false;
    void getWorktreeCreateCommand({ id: projectId, path: directory }).catch(() => "").then((command) => {
      if (!cancelled) setOptions({ directory, projectId, usesCreateCommand: Boolean(command) });
    });
    return () => { cancelled = true; };
  }, [directory, projectId]);
  React.useEffect(() => {
    if (!directory || initialSourceBranch || !branches?.all || branchesFetchedAt <= 0) return;
    let cancelled = false;
    void getRootBranch(directory).catch(() => null).then((branch) => {
      if (!cancelled) setRoot({ directory, branch });
    });
    return () => { cancelled = true; };
  }, [directory, initialSourceBranch, branches?.all, branchesFetchedAt]);

  const host: NewWorktreeHost = React.useMemo(() => ({
    fetchBranches: (target, remote) => { void useGitStore.getState().fetchBranches(target.path, git, { remote }); },
    validate: validateWorktreeCreate,
    create: async (target, args) => {
      const metadata = await createWorktreeWithDefaults(target, {
        ...args, setupCommands: await resolveWorktreeSetupCommands(target),
      });
      if (metadata.provenance?.kind !== "contributor-fork") return metadata;
      return {
        ...metadata,
        checkoutTrust: async () => {
          await waitForWorktreeBootstrap(metadata.path);
          const { actions, digest } = await git.inspectCheckoutTrust(metadata.path);
          return {
            actions: actions.map((action) => action.label),
            decide: async (decision) => { await git.decideCheckoutTrust(metadata.path, digest, decision); },
          };
        },
      };
    },
    attachReference: async (selection, context) => {
      const draft = useSessionUIStore.getState().newSessionDraft;
      if (!draft.open || !draft.workDraftId) return;
      const failure = await attachBoardReference({ sourceControl, trackers }, selection, context, {
        kind: "draft", workDraftId: draft.workDraftId, runtimeKey: getRuntimeKey(),
      });
      return failure ? { label: failure.label, error: failure.error } : undefined;
    },
    attachGuest: (guest) => useInputStore.getState().setPendingGuestIssue(guest),
    guestBranch: (guest) => guestWorktreeBranch(guest.id, guest.kind === "pull" ? "pull" : "issue"),
  }), [git, sourceControl, trackers]);

  return {
    branches: branches ?? undefined,
    branchesFetchedAt,
    isLoadingBranches,
    rootBranch: root && root.directory === directory ? root.branch : null,
    rootBranchPending: Boolean(directory && !initialSourceBranch && root?.directory !== directory),
    usesCreateCommand: options !== null && options.directory === directory && options.projectId === projectId && options.usesCreateCommand,
    repositoryContext,
    repositoryReady,
    repositoryDescriptor,
    descriptorOf,
    trackerSources,
    guestAttachItems,
    host,
  };
}

function WorktreeReferencePicker(props: ReferencePickerDialogProps) {
  const browser = useHook(() => {
    const isMobile = useUIStore((state) => state.isMobile);
    return nativeReferenceBrowser(useReferenceBrowser({
      source: props.source, directory: props.directory, directories: props.directories, isMobile,
      initialGitHubKind: props.initialGitHubKind,
    }));
  });
  return <ReferencePickerDialog {...props} browser={browser()} />;
}

const renderReferencePicker = (props: ReferencePickerDialogProps) => <WorktreeReferencePicker {...props} />;

export function NewWorktreeDialogHost(props: NewWorktreeDialogHostProps) {
  const sources = liveProps(useHook(() => useWorktreeSources(props)));
  return <NewWorktreeDialog {...props} {...sources} renderReferencePicker={renderReferencePicker} />;
}
