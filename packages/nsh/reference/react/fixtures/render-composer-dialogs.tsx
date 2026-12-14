import { useEffect, useRef, useState } from "react";

import { composerReferenceKey, type ComposerReference } from "@/components/chat/composer/composerReferences";
import { renderComposerDialogs } from "@/components/chat/composer/input/renderComposerDialogs";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeSystemProvider } from "@/contexts/ThemeSystemContext";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { getDefaultTheme } from "@/lib/theme/themes";

import { composerDialogsGuest, composerDialogsPopup, composerDialogsProject, composerDialogsRepository, composerDialogsSharedPage, composerDialogsStateOf, composerDialogsTracker } from "../../../src/ui/render-composer-dialogs.states";

const state = composerDialogsStateOf(new URLSearchParams(location.search).get("state") ?? "");
const noop = () => {};
const asyncNoop = async () => {};

function Frame() {
  const { t } = useI18n();
  const [active, setActive] = useState<string>(state.branch);
  const [attachOpen, setAttachOpen] = useState(state.branch === "attachment");
  const [references, setReferences] = useState<ComposerReference[]>([composerDialogsSharedPage]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const picker = active === "reference" ? { source: "repository" as const } : null;
  const shared = active === "shared-page" ? composerDialogsSharedPage : null;
  const close = () => setActive("");
  const closeOnFalse = (open: boolean) => { if (!open) close(); };
  const tag = () => {
    const sheet = [...document.querySelectorAll('[role="dialog"]')].find((dialog) => dialog.textContent?.includes(t("chat.chatInput.actions.addAttachment")));
    sheet?.setAttribute("data-testid", `${state.id}-attach`);
    const buttons = [...(sheet?.querySelectorAll("button") ?? [])];
    const actions = [
      ["camera", t("chat.chatInput.actions.takePhoto")], ["files", t("chat.chatInput.actions.attachFiles")],
      ["repository", t(`chat.chatInput.actions.linkRepositoryItem.${composerDialogsRepository.terminology.changeRequest}`, { provider: composerDialogsRepository.label })],
      ["tracker-linear", composerDialogsTracker.label], ["guest-fixture", composerDialogsGuest.name],
    ];
    for (const [id, label] of actions) buttons.find((button) => button.textContent?.trim() === label)?.setAttribute("data-testid", `${state.id}-${id}`);
  };
  useEffect(() => {
    tag();
    const observer = new MutationObserver(tag);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  });
  return (
    <div data-testid={state.id} dir={state.direction} style={{ width: state.width, height: state.height }}>
      {renderComposerDialogs({
        referencePickerState: { referencePicker: picker, setReferencePicker: close },
        mobileShell: { mobileShell: { cancelOverlayCloseRestore: noop, skipNextOverlayCloseRestore: noop } },
        language: { referencePickerDirectory: null, referenceScope: { directories: null }, linkedReferences: references, openSharedPageKey: shared ? composerReferenceKey(shared) : null, setOpenSharedPageKey: close },
        referencePicker: { attachReferences: async () => null, repositoryDescriptor: composerDialogsRepository, openGitHubPicker: noop },
        referenceDrafts: { attachDialogGuestId: active === "guest" ? composerDialogsGuest.id : null, attachDialogItem: null, setAttachDialogGuestId: close, setAttachDialogItem: noop, updateLinkedReferences: setReferences },
        sessionScope: { reviewDialogMounted: active === "review" || active === "review-closed", reviewDialogOpen: active === "review", setReviewDialogOpen: closeOnFalse, currentSessionDirectoryForSync: null, currentDirectory: null },
        reviewFlow: { reviewFlowSubmitting: false, handleStartReviewFlow: asyncNoop },
        attachmentPreview: { attachmentPreviewMounted: active === "preview", attachmentPreview: composerDialogsPopup, handleAttachmentPreviewOpenChange: closeOnFalse },
        preferences: { isMobile: state.mobile, currentTheme: getDefaultTheme(false) },
        referenceActions: { openSharedPage: shared, trackerPickers: [{ ...composerDialogsTracker, open: noop }], guestAttachItems: [composerDialogsGuest], openGuestAttach: noop },
        filePicker: { fileInputRef, cameraInputRef, handleLocalFileSelect: asyncNoop, handleCameraPhotoSelect: asyncNoop, handlePickLocalFiles: noop, handlePickCameraPhoto: noop },
        mobilePanels: { mobileAttachMenuOpen: attachOpen, setMobileAttachMenuOpen: setAttachOpen, mobileDraftPicker: active === "draft" ? "project" : null },
        i18n: { t },
        draftTarget: {
          showDraftTargetSelectors: active === "draft", selectedDraftProject: composerDialogsProject, draftProjects: [composerDialogsProject],
          selectedMachineId: null, machineOptions: [], handleDraftMachineChange: noop, selectedDraftDirectory: null,
          selectedDraftBranchLabel: null, selectedDraftBranchIsKnown: false, selectedDraftDirectoryHasUncommittedChanges: false,
          projectRootBranchOption: null, worktreeBranchOptions: [], spaceBranchOptions: [], machineBranchOptions: [], machineWorktreeOptions: [],
          handleCreateMachineWorktree: asyncNoop, draftBranchItems: [], shouldShowDraftBranchSelector: false, handleDraftProjectChange: noop,
          handleDraftDirectoryChange: noop, handleCreateSpace: noop, handleCreateCustomWorktree: noop, handleMobileDraftPickerChange: close,
          newSpaceProject: active === "space" ? composerDialogsProject : null, setNewSpaceProject: close,
          newWorktreeProject: active === "worktree" ? composerDialogsProject : null, setNewWorktreeProject: close, handleCustomWorktreeCreated: noop,
        },
      })}
    </div>
  );
}

export function RenderComposerDialogsFixture() {
  const translated = state.direction === "rtl";
  const [ready, setReady] = useState(!translated);
  useEffect(() => {
    if (translated) void useI18nStore.getState().setLocale("ar").then(() => setReady(true));
  }, [translated]);
  return (
    <I18nProvider>
      <ThemeSystemProvider>
        <TooltipProvider>
          <div className="inline-flex flex-col items-start bg-background p-4 text-foreground">
            {ready ? <Frame /> : null}
          </div>
        </TooltipProvider>
      </ThemeSystemProvider>
    </I18nProvider>
  );
}
