import { computed, effect, signal, untracked } from "nsh";

import { useParallelComposer } from "@/components/chat/composer/parallel/useParallelComposer";
import type { ComposerText } from "@/components/chat/composer/state/composerText";
import { getRegisteredRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import { openParallelComposer } from "@/lib/multirun/openParallelComposer";
import { resolveWorktreeSetupCommands } from "@/lib/sharedTrustConfirmation";
import { useActiveSpaceTarget, useSpaceModelOffer } from "@/lib/spaces/space-model-offer";
import { getRootBranch } from "@/lib/worktrees/worktreeStatus";
import type { AttachedFile } from "@/stores/types/sessionTypes";
import { useGitBranches, useGitBranchesFetchedAt, useGitLoadingBranches, useGitLoadingStatus, useGitStore, useIsGitRepo } from "@/stores/useGitStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useInputStore } from "@/sync/input-store";
import { useEffect } from "react";

import { promptAttachment } from "../../sources/live-source";
import { select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { getRuntimeKey } from "../../state/runtime-switch";
import { dataUrlOf, type Attachment } from "../../ui/composer/attachments";
import type { ComposerApi } from "../../ui/composer/Composer";
import type { BranchSelectorState } from "../../ui/multirun-branch-selector";
import type { ParallelComposerStripProps } from "../../ui/parallel-composer-strip";

export { openParallelComposer };

type RunEditor = Pick<ComposerApi, "text" | "attachments">;

export type ParallelRunInput<Editor extends RunEditor> = {
  enabled: boolean;
  draftOpen: () => boolean;
  projectId: () => string | null;
  draftId: () => number;
  editor: () => Editor | null;
  setText: (editor: Editor, text: string) => void;
  clear: (editor: Editor) => void;
  reportFailure: (error: unknown) => void;
};

async function inputFileOf(attachment: Attachment): Promise<AttachedFile> {
  const { mime, bytes, restoredUrl } = await promptAttachment(attachment);
  const filename = attachment.filename;
  const content = new Uint8Array(bytes);
  return {
    id: `parallel-run-${attachment.id}`,
    file: attachment.file ?? new File([content], filename, { type: mime }),
    dataUrl: restoredUrl ?? dataUrlOf(mime, content),
    mimeType: mime,
    filename,
    size: content.length,
    source: "local",
    serverPath: restoredUrl ?? undefined,
    agentPath: attachment.restoredFile?.filename,
  };
}

function useProjectBranches(directory: string | null): BranchSelectorState {
  const git = getRegisteredRuntimeAPIs()?.git;
  const branches = useGitBranches(directory);
  const isGitRepo = useIsGitRepo(directory);
  const loadingStatus = useGitLoadingStatus(directory);
  const loadingBranches = useGitLoadingBranches(directory);
  const fetched = useGitBranchesFetchedAt(directory) > 0 && Boolean(branches?.all);
  const fetchStatus = useGitStore((state) => state.fetchStatus);
  const fetchBranches = useGitStore((state) => state.fetchBranches);

  useEffect(() => {
    if (!directory || !git || isGitRepo !== null || loadingStatus) return;
    void fetchStatus(directory, git, { silent: true });
  }, [directory, git, fetchStatus, isGitRepo, loadingStatus]);
  useEffect(() => {
    if (!directory || !git || isGitRepo !== true || fetched) return;
    void fetchBranches(directory, git);
  }, [directory, git, isGitRepo, fetched, fetchBranches]);

  const all = branches?.all ?? [];
  const isLoading = loadingStatus || (isGitRepo === true && loadingBranches);
  return {
    localBranches: all.filter((name) => !name.startsWith("remotes/")).sort(),
    remoteBranches: all.filter((name) => name.startsWith("remotes/")).map((name) => name.slice("remotes/".length)).sort(),
    isLoading,
    isGitRepository: !directory ? null : isGitRepo ?? (!isLoading && branches?.all ? true : null),
  };
}

export function createParallelRun<Editor extends RunEditor>(input: ParallelRunInput<Editor>) {
  const pendingMessage = signal<{ text: string; clear: boolean } | null>(null);
  const preparing = signal(false);
  const holdsFiles = signal(false);

  const launchedDraft = () => JSON.stringify([getRuntimeKey(), input.draftOpen(), input.draftId(), input.editor()?.text()]);
  let launched: string | null = null;

  const readText = () => untracked(pendingMessage)?.text ?? untracked(input.editor)?.text() ?? "";
  const setMessage = (text: string, options?: { otherDraft?: boolean }) =>
    queueMicrotask(() => pendingMessage.set({ text, clear: text === "" && options === undefined }));
  effect(() => {
    const editor = input.editor();
    const message = pendingMessage();
    if (!editor || !message) return;
    untracked(() => {
      pendingMessage.set(null);
      if (message.clear) {
        if (launched === launchedDraft()) input.clear(editor);
      }
      else input.setText(editor, message.text);
    });
  });

  const composerText: ComposerText = { get: readText, set: setMessage, subscribe: () => () => undefined };

  const parallel = useHook(() => useParallelComposer({
    enabled: input.enabled,
    draftOpen: input.draftOpen(),
    draftProjectId: input.projectId(),
    text: composerText,
    setMessage,
  }));

  const projects = select(useProjectsStore, (state) => state.projects);
  const activeProjectId = select(useProjectsStore, (state) => state.activeProjectId);
  const project = computed(() => {
    const id = input.projectId() ?? activeProjectId();
    const found = projects().find((entry) => entry.id === id);
    return found ? { id: found.id, path: found.path } : null;
  });
  const projectPath = computed(() => (parallel().isActive ? project()?.path ?? null : null));
  const place = useHook(() => {
    const spaceTarget = useActiveSpaceTarget();
    const inSpace = useSpaceModelOffer(spaceTarget) !== null;
    const branchOptions = useProjectBranches(projectPath());
    return { spaceTarget, inSpace, branchOptions };
  });
  const rootBranch = computed(() => {
    const path = projectPath();
    return path ? getRootBranch(path).catch(() => null) : null;
  });

  const launching = () => preparing() || parallel().isLaunching;
  const launchWithFiles = async (attachments: readonly Attachment[]) => {
    preparing.set(true);
    holdsFiles.set(true);
    const target = () => untracked(() => JSON.stringify([getRuntimeKey(), input.draftOpen(), input.draftId(), input.projectId()]));
    const launchedFor = target();
    const ids = new Set<string>();
    try {
      const files = await Promise.all(attachments.map(inputFileOf));
      if (target() !== launchedFor) return;
      for (const file of files) ids.add(file.id);
      const store = useInputStore.getState();
      store.setAttachedFiles([...store.attachedFiles, ...files]);
      launched = untracked(launchedDraft);
      await untracked(parallel).launch();
    } catch (error) {
      input.reportFailure(error);
    } finally {
      const store = useInputStore.getState();
      const left = store.attachedFiles.filter((file) => !ids.has(file.id));
      if (left.length !== store.attachedFiles.length) store.setAttachedFiles(left);
      holdsFiles.set(false);
      preparing.set(false);
    }
  };
  const launch = () => {
    const editor = untracked(input.editor);
    if (!editor || untracked(launching) || !untracked(parallel).isActive) return;
    const attachments = editor.attachments();
    if (attachments.length > 0) void launchWithFiles(attachments);
    else {
      launched = untracked(launchedDraft);
      void untracked(parallel).launch().catch(input.reportFailure);
    }
  };

  return {
    open: () => {
      if (untracked(input.draftOpen)) untracked(parallel).enter();
      else openParallelComposer(readText());
    },
    submit: (): boolean => {
      const current = untracked(parallel);
      if (!current.isActive) return false;
      if (current.runCount >= 2) launch();
      return true;
    },
    holdsFiles,
    footer: () => {
      const current = parallel();
      return current.isActive ? { runCount: current.runCount, launching: launching(), onLaunch: launch } : null;
    },
    strip: (): ParallelComposerStripProps => ({
      testID: "parallel-composer",
      parallel: parallel(),
      project: project(),
      spaceTarget: place().spaceTarget,
      inSpace: place().inSpace,
      isGitRepository: place().branchOptions.isGitRepository,
      branchOptions: place().branchOptions,
      rootBranch: rootBranch(),
      resolveSetupCommands: resolveWorktreeSetupCommands,
    }),
  };
}
