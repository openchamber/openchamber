import { computed, effect, keymap, platform } from "nsh";

import { getBrowseParentPath } from "@/components/session/directoryExplorerStart";
import { opencodeClient } from "@/lib/opencode/client";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { GLOBAL_IDENTITY_ID } from "@/lib/source-control/identity";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { t } from "../lib/i18n";
import { snapshot } from "../state/bind";
import type { ExplorerClone } from "./directory-explorer-clone";
import type { DirectoryExplorerDialogProps } from "./directory-explorer-dialog.types";
import type { ExplorerListing } from "./directory-explorer-listing";
import type { BrowseEntry, ExplorerView } from "./directory-explorer-model";
import {
  appendBrowsePathSegment,
  ensureBrowseDirectoryPath,
  hasTrailingPathSeparator,
  lastPathSegment,
  normalizeDirectoryPath,
} from "./directory-explorer-paths";
import { toast } from "./toast";

export function createExplorerActions(folders: ExplorerListing, clone: ExplorerClone, props: DirectoryExplorerDialogProps) {
  const {
    rows, highlightedIndex, targetPath, selectionPaths, isCloneMode, isConfirming, isAlreadyAdded, isOpenCodeView, shouldCreateTarget,
    rowBoxes, viewport, isMobile, addedProjectOf, selectedPaths, isAddingProject, realPaths, addedProjectsByPath, cloneRemoteUrl,
    cloneRecovery, query, resolvedQuery, browseDirectoryDisplayPath, requestedView, focusPath, fileSystemAccess, isOpeningFinder,
    isLoading, canSelect, togglePathSelection, pathFocused, pathComposing, submitTarget,
  } = folders;
  const { canSubmitClone, existingRepository, selectedGitIdentity, identityChosen, cloneSelection } = clone;

  const highlightedRow = () => rows()[highlightedIndex()] ?? null;
  const submitModifierLabel = () =>
    props.submitModifierLabel ?? (platform.os === "macos" || platform.os === "ios" ? "⌘" : "Ctrl");
  const submitTargetName = () => lastPathSegment(targetPath());
  const submitActionLabel = () => {
    if (selectionPaths().length > 0) return t("directoryExplorerDialog.actions.addSelected", { count: selectionPaths().length });
    if (isCloneMode()) {
      if (isConfirming()) return t("directoryExplorerDialog.actions.cloning");
      return isAlreadyAdded() ? t("directoryExplorerDialog.actions.alreadyAdded") : t("directoryExplorerDialog.actions.cloneAndAdd");
    }
    if (isOpenCodeView()) return t("directoryExplorerDialog.actions.addProject");
    if (isAlreadyAdded()) return t("directoryExplorerDialog.actions.alreadyAdded");
    if (isConfirming()) return t("directoryExplorerDialog.actions.adding");
    return shouldCreateTarget()
      ? t("directoryExplorerDialog.actions.createNamed", { name: submitTargetName() })
      : t("directoryExplorerDialog.actions.addNamed", { name: submitTargetName() });
  };

  effect(() => {
    const index = highlightedIndex();
    const box = rowBoxes.get(index);
    if (!box || !folders.scroller || viewport.height <= 0) return;
    if (box.y < viewport.offset) folders.scroller.scrollTo({ y: box.y, animated: false });
    else if (box.y + box.height > viewport.offset + viewport.height) folders.scroller.scrollTo({ y: box.y + box.height - viewport.height, animated: false });
  });

  const handleClose = () => {
    folders.cloneController?.abort();
    props.onOpenChange(false);
  };

  const openProjectDraft = (projectId: string, projectPath: string) => {
    if (props.onProjectAdded) {
      props.onProjectAdded({ id: projectId, path: projectPath });
      return;
    }
    if (isMobile()) snapshot(useUIStore).setSessionSwitcherOpen(false);
    snapshot(useSessionUIStore).openNewSessionDraft({ selectedProjectId: projectId, directoryOverride: projectPath });
    handleClose();
  };

  const failedToAdd = () =>
    toast.error(t("directoryExplorerDialog.toast.failedToAddProject"), {
      description: t("directoryExplorerDialog.toast.selectValidDirectoryPath"),
    });

  const handleQuickAdd = async (path: string) => {
    if (isConfirming() || addedProjectOf(path)) return;
    const project = await snapshot(useProjectsStore).addProject(path);
    if (!project) {
      failedToAdd();
      return;
    }
    openProjectDraft(project.id, project.path);
  };

  const finalizeSelection = async (target: string) => {
    const capturedRuntime = getRuntimeKey();
    if (isConfirming()) return;
    const clone = isCloneMode();
    if (clone && (!canSubmitClone() || folders.cloneController)) return;
    const selectionToAdd = clone ? [] : selectedPaths().filter((path) => Boolean(normalizeDirectoryPath(path)) && !addedProjectOf(path));
    if (selectionToAdd.length === 0 && (!target || addedProjectOf(target))) return;
    let selectedTarget = target;
    let setupRequired = false;
    const store = snapshot(useProjectsStore);
    const shouldCreateSelection = !clone && shouldCreateTarget() && normalizeDirectoryPath(target) === normalizeDirectoryPath(targetPath());
    const [repository, identity] = [existingRepository(), selectedGitIdentity()];
    const bindIdentity = !clone && identityChosen() ? props.applyIdentityToRepository : undefined;

    isAddingProject.set(true);
    try {
      const normalized = normalizeDirectoryPath(target);
      if (selectionToAdd.length === 0 && !clone && normalized && !realPaths().has(normalized)) {
        const realPath = normalizeDirectoryPath((await opencodeClient.getDirectoryRealPaths([target])).get(target));
        if (realPath && addedProjectsByPath().has(realPath)) return;
      }
      if (clone) {
        const remoteUrl = cloneRemoteUrl().trim();
        if (!remoteUrl) {
          toast.error(t("directoryExplorerDialog.toast.cloneUrlRequired"));
          return;
        }
        const selection = cloneSelection();
        const run = props.runGitClone;
        if (!selection || !run) return;
        const recovery = cloneRecovery().start();
        if (!recovery) return;
        const controller = new AbortController();
        folders.cloneController = controller;
        const result = await run({
          remoteUrl,
          destinationPath: target,
          gitIdentityId: identity && identity.id !== GLOBAL_IDENTITY_ID ? identity.id : undefined,
          providerAccount: identity?.account ?? undefined,
          selection,
          signal: controller.signal,
          onOperation: recovery.onOperation,
        }).finally(recovery.finish);
        if (result.status === "cancelled") return;
        setupRequired = result.status === "setup-required";
        selectedTarget = target;
      } else if (selectionToAdd.length > 0) {
        const added = await store.addProjects(selectionToAdd);
        if (added.length === 0) {
          failedToAdd();
          return;
        }
        toast.success(t("directoryExplorerDialog.toast.addedProjects", { count: added.length }));
        selectedPaths.set([]);
        handleClose();
        return;
      } else if (shouldCreateSelection) {
        await opencodeClient.createDirectory(target, { asProject: true });
      }
      if (capturedRuntime !== getRuntimeKey()) return;
      const project = await store.addProject(selectedTarget);
      if (!project) return failedToAdd();
      if (bindIdentity && identity && repository && repository.directory === selectedTarget) {
        const outcome = await bindIdentity({
          directory: project.path,
          remoteName: repository.primaryRemote?.name ?? null,
          identity,
        });
        if (outcome.status === "failed" && outcome.reason !== "runtime") toast.warning(t("directoryExplorerDialog.existing.bindFailed"));
      }
      openProjectDraft(project.id, project.path);
      if (setupRequired) {
        if (props.mobileAppActions) props.mobileAppActions.openChanges();
        else snapshot(useUIStore).openContextSurface(project.path, "git");
        toast.warning(t("directoryExplorerDialog.clone.setupRequired"));
      }
    } catch (error) {
      if (capturedRuntime !== getRuntimeKey()) return;
      toast.error(t("directoryExplorerDialog.toast.failedToSelectDirectory"), {
        description: error instanceof Error ? error.message : t("directoryExplorerDialog.toast.unknownError"),
      });
    } finally {
      folders.cloneController = null;
      isAddingProject.set(false);
    }
  };

  const browseToDisplayPath = (displayPath: string) => query.set(ensureBrowseDirectoryPath(displayPath));
  const browseToEntry = (entry: BrowseEntry) => query.set(appendBrowsePathSegment(resolvedQuery(), entry.name));
  const parentDisplayPath = () => getBrowseParentPath(browseDirectoryDisplayPath());
  const browseUp = () => {
    const parent = parentDisplayPath();
    if (parent) browseToDisplayPath(parent);
  };

  const selectView = (next: ExplorerView, displayPath?: string) => {
    requestedView.set(next);
    if (next === "clone") selectedPaths.set([]);
    highlightedIndex.set(0);
    if (displayPath) browseToDisplayPath(displayPath);
    if (next !== "opencode") focusPath();
  };

  const handleOpenInFinder = async () => {
    const access = fileSystemAccess();
    if (!access?.canRequestAccess || isOpeningFinder()) return;
    isOpeningFinder.set(true);
    try {
      const result = await access.requestAccess(targetPath());
      if (!result.success || !result.path) {
        if (result.error && result.error !== "Directory selection cancelled") {
          toast.error(t("directoryExplorerDialog.toast.failedToSelectDirectory"), { description: result.error });
        }
        return;
      }
      const accessResult = await access.startAccessing(result.path);
      if (!accessResult.success) {
        toast.error(t("directoryExplorerDialog.toast.failedToOpenDirectory"), {
          description: accessResult.error || t("directoryExplorerDialog.toast.desktopCouldNotGrantAccess"),
        });
        return;
      }
      await finalizeSelection(result.path);
    } catch (error) {
      toast.error(t("directoryExplorerDialog.toast.failedToSelectDirectory"), {
        description: error instanceof Error ? error.message : t("directoryExplorerDialog.toast.unknownError"),
      });
    } finally {
      isOpeningFinder.set(false);
    }
  };

  const moveHighlight = (direction: 1 | -1) => {
    const count = rows().length;
    highlightedIndex.set(direction === 1 ? Math.min(count - 1, highlightedIndex() + 1) : Math.max(0, highlightedIndex() - 1));
  };

  const spaceSelects = () => hasTrailingPathSeparator(resolvedQuery()) && !isCloneMode();
  const openHighlighted = () => {
    const row = highlightedRow();
    if (row && !isLoading()) browseToEntry(row);
  };
  const toggleHighlighted = () => {
    const row = highlightedRow();
    if (canSelect() && row && !row.added) togglePathSelection(row.path);
  };
  const pathKeysActive = computed(() => props.open && pathFocused() && !pathComposing());
  const primaryKey = platform.os === "macos" || platform.os === "ios" ? "mod" : "ctrl";
  effect(() => {
    if (!pathKeysActive()) return;
    const down = () => moveHighlight(1);
    const up = () => moveHighlight(-1);
    return keymap.bind({ down, up, "ctrl+n": down, "ctrl+p": up }, { forFocus: true, when: "always", overFocused: true, repeat: true });
  });
  effect(() => {
    if (!pathKeysActive()) return;
    return keymap.bind({
      enter: openHighlighted,
      [`${primaryKey}+up`]: browseUp,
      [`${primaryKey}+enter`]: () => void finalizeSelection(submitTarget()),
      escape: () => handleClose(),
    }, { forFocus: true, when: "always", overFocused: true });
  });
  effect(() => {
    if (!pathKeysActive() || !spaceSelects()) return;
    return keymap.bind("space", toggleHighlighted, { forFocus: true, when: "always", overFocused: true });
  });

  return {
    parentDisplayPath, browseUp, browseToEntry, handleQuickAdd, handleOpenInFinder, submitModifierLabel, submitActionLabel,
    finalizeSelection, selectView, handleClose,
  };
}

export type ExplorerActions = ReturnType<typeof createExplorerActions>;
