import { host, signal, View } from "nsh";

import { composerReferenceKey } from "@/components/chat/composer/composerReferences";
import { getDefaultTheme } from "@/lib/theme/themes";

import { showLocale } from "../../src/lib/i18n";
import { renderComposerDialogs } from "../../src/ui/render-composer-dialogs";
import { composerDialogsGuest, composerDialogsPopup, composerDialogsProject, composerDialogsRepository, composerDialogsSharedPage, composerDialogsStateOf, composerDialogsTracker } from "../../src/ui/render-composer-dialogs.states";
import { probe } from "../probe";

export function RenderComposerDialogsFixture() {
  const state = composerDialogsStateOf(String(host.params.state ?? ""));
  const active = signal<string>(state.branch);
  const attachment = signal(state.branch === "attachment");
  const translated = state.direction === "rtl";
  const ready = signal(!translated);
  if (translated) void showLocale("ar").then(() => ready.set(true));
  const close = () => active.set("");
  const onOpenChange = (open: boolean) => { if (!open) close(); };
  const report = (action: string) => probe(`${state.id}:${action}`);
  return (
    <View testID="fixture" class="self-start items-start bg-background p-4 text-foreground">
      <View testID={state.id} style={{ width: state.width, height: state.height, direction: state.direction }}>
        {ready() ? renderComposerDialogs({
          testID: state.id,
          mobile: state.mobile,
          referencePicker: active() === "reference" ? { source: "repository", directory: null, onOpenChange, onConfirm: async () => null } : null,
          review: active() === "review" || active() === "review-closed" ? { open: active() === "review", onOpenChange, projectDirectory: null, onConfirm: report("review") } : null,
          guestAttach: active() === "guest" ? { guestId: composerDialogsGuest.id, item: null, onOpenChange } : null,
          preview: active() === "preview" ? { popup: composerDialogsPopup, onOpenChange } : null,
          sharedPages: {
            references: [composerDialogsSharedPage],
            openKey: active() === "shared-page" ? composerReferenceKey(composerDialogsSharedPage) : null,
            openPage: active() === "shared-page" ? composerDialogsSharedPage : null,
            onClose: close,
            updateLinkedReferences: report("shared-page-updated"),
          },
          filePicker: { handlePickLocalFiles: report("files"), handlePickCameraPhoto: report("camera") },
          mobileAttach: {
            open: attachment(),
            setOpen: (open) => {
              report(`attach:${open}`)();
              attachment.set(open);
            },
            cancelOverlayCloseRestore: report("cancel-restore"),
            skipNextOverlayCloseRestore: report("skip-restore"),
            repositoryDescriptor: composerDialogsRepository,
            openGitHubPicker: report("repository"),
            trackerPickers: [{ ...composerDialogsTracker, open: report("tracker:linear") }],
            guestAttachItems: [composerDialogsGuest],
            openGuestAttach: (id) => report(`guest:${id}`)(),
          },
          draftTarget: active() === "draft" ? {
            openPicker: "project", projects: [composerDialogsProject], selectedProject: composerDialogsProject, selectedDirectory: null,
            selectedBranchLabel: null, selectedBranchIsKnown: false, hasUncommittedChanges: false, projectRootBranchOption: null,
            worktreeBranchOptions: [], spaceBranchOptions: [], machineBranchOptions: [], branchItems: [], showBranchSelector: false,
            onProjectChange: report("project"), onDirectoryChange: report("directory"), onOpenPickerChange: close, theme: getDefaultTheme(false),
          } : null,
          newSpace: active() === "space" ? { open: true, onOpenChange, project: composerDialogsProject, listSpacePlaces: async () => [] } : null,
          newWorktree: active() === "worktree" ? { open: true, onOpenChange, project: composerDialogsProject } : null,
        }) : null}
      </View>
    </View>
  );
}
