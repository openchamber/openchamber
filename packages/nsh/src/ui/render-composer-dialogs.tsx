import { computed, View } from "nsh";

import { composerReferenceKey, withComposerReferences, type ComposerReference } from "@/components/chat/composer/composerReferences";
import type { GuestAttachItem } from "@/hooks/useGuestSurfaces";
import type { SourceControlProviderDescriptor } from "@/lib/source-control/providers/descriptor";

import { t } from "../lib/i18n";
import { AttachmentPickerInput } from "./composer-attachment-picker-input";
import type { MobileDraftTargetSheetsProps } from "./draft-target-selectors";
import { MobileDraftTargetSheets } from "./draft-target-selectors";
import { GuestAttachDialog } from "./guest-attach-dialog";
import { GuestIcon } from "./guest-rail-icon";
import type { IconName } from "./icons";
import { MobileOverlayPanel } from "./mobile-overlay-panel/mobile-overlay-panel";
import { MobileSheetRow } from "./mobile-sheet-list/mobile-sheet-list";
import { NewSpaceDialog } from "./new-space-dialog";
import { NewWorktreeDialog } from "./new-worktree-dialog";
import { ProviderIcon } from "./provider-icon";
import { ReferencePickerDialog } from "./reference-picker-dialog";
import { ReviewFlowDialog } from "./review-flow-dialog";
import { SharedPageCardDialog } from "./shared-page-card-dialog";
import { SharedPageChip } from "./shared-page-chip";
import { ToolOutputDialog } from "./tool-output-dialog";

type SharedPage = Extract<ComposerReference, { kind: "shared-page" }>;
type ChipProps = Parameters<typeof SharedPageChip>[0];
type PickerProps = Parameters<typeof ReferencePickerDialog>[0];
type GuestProps = Parameters<typeof GuestAttachDialog>[0];
type ReviewProps = Parameters<typeof ReviewFlowDialog>[0];
type PreviewProps = Parameters<typeof ToolOutputDialog>[0];
type FileInputProps = Omit<Parameters<typeof AttachmentPickerInput>[0], "camera">;

export type ComposerDialogDependencies = {
  referencePicker?: Omit<PickerProps, "open" | "purpose" | "selection"> | null;
  guestAttach?: GuestProps | null;
  review?: ReviewProps | null;
  preview?: Omit<PreviewProps, "isMobile"> | null;
  mobile?: boolean;
  sharedPages?: {
    references: readonly ComposerReference[];
    openKey: string | null;
    openPage: SharedPage | null;
    onClose: () => void;
    updateLinkedReferences: (update: (current: ComposerReference[]) => ComposerReference[]) => void;
    chip?: (reference: SharedPage) => Omit<ChipProps, "reference" | "onChange">;
  };
  filePicker?: {
    fileInput?: FileInputProps;
    cameraInput?: FileInputProps;
    handlePickLocalFiles: () => void;
    handlePickCameraPhoto: () => void;
  };
  mobileAttach?: {
    open: boolean;
    setOpen: (open: boolean) => void;
    cancelOverlayCloseRestore: () => void;
    skipNextOverlayCloseRestore: () => void;
    repositoryDescriptor: SourceControlProviderDescriptor;
    openGitHubPicker: () => void;
    trackerPickers: readonly { provider: string; icon: IconName; label: string; open: () => void }[];
    guestAttachItems: readonly (Omit<GuestAttachItem, "icon"> & { icon: IconName })[];
    openGuestAttach: (id: string) => void;
  };
  draftTarget?: MobileDraftTargetSheetsProps | null;
  newSpace?: Parameters<typeof NewSpaceDialog>[0] | null;
  newWorktree?: Parameters<typeof NewWorktreeDialog>[0] | null;
  testID?: string;
};

export function renderComposerDialogs(dependencies: ComposerDialogDependencies) {
  return <ComposerDialogs {...dependencies} />;
}

function ComposerDialogs(props: ComposerDialogDependencies) {
  const part = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;
  const referencePicker = () => props.referencePicker ?? null;
  const guest = () => props.guestAttach ?? null;
  const review = () => props.review ?? null;
  const preview = () => props.preview ?? null;
  const sharedPages = () => props.sharedPages;
  const hiddenPages = () => {
    const pages = sharedPages();
    return pages?.references.filter((reference): reference is SharedPage => reference.kind === "shared-page" && composerReferenceKey(reference) !== pages.openKey) ?? [];
  };
  const syncSharedPage = (next: SharedPage) => sharedPages()?.updateLinkedReferences((current) => withComposerReferences(current, [next]));
  const fileInput = () => props.filePicker?.fileInput ?? null;
  const cameraInput = () => props.mobile ? props.filePicker?.cameraInput ?? null : null;
  const attach = () => props.mobile ? props.mobileAttach ?? null : null;
  const repositories = computed(() => {
    const menu = attach();
    return menu ? [menu.repositoryDescriptor] : [];
  });
  const draftTarget = () => props.mobile ? props.draftTarget ?? null : null;

  const closeAnd = (restore: "cancel" | "skip", action?: () => void, defer = true) => {
    const menu = attach();
    if (!menu) return;
    if (restore === "cancel") menu.cancelOverlayCloseRestore();
    else menu.skipNextOverlayCloseRestore();
    menu.setOpen(false);
    if (!action) return;
    if (defer) requestAnimationFrame(action);
    else action();
  };

  return (
    <>
      {() => {
        const picker = referencePicker();
        return picker ? <ReferencePickerDialog {...picker} open purpose="attach" selection="multiple" testID={part("references")} /> : null;
      }}
      {() => {
        const dialog = guest();
        return dialog?.guestId ? <GuestAttachDialog {...dialog} /> : null;
      }}
      {() => {
        const dialog = review();
        return dialog ? <ReviewFlowDialog {...dialog} testID={part("review")} /> : null;
      }}
      <View class="hidden" accessibilityElementsHidden>
        <Each of={hiddenPages()} key={composerReferenceKey}>
          {(reference) => <SharedPageChip {...sharedPages()?.chip?.(reference())} reference={reference()} onChange={syncSharedPage} />}
        </Each>
      </View>
      <SharedPageCardDialog reference={sharedPages()?.openPage ?? null} onChange={syncSharedPage} onClose={() => sharedPages()?.onClose()} />
      {() => {
        const popup = preview();
        return popup ? <ToolOutputDialog {...popup} isMobile={props.mobile ?? false} /> : null;
      }}
      {() => {
        const input = fileInput();
        return input ? <AttachmentPickerInput {...input} /> : null;
      }}
      {() => {
        const input = cameraInput();
        return input ? <AttachmentPickerInput {...input} camera /> : null;
      }}
      {attach() ? (
        <MobileOverlayPanel open={attach()?.open ?? false} title={t("chat.chatInput.actions.addAttachment")} onClose={() => attach()?.setOpen(false)} testID={part("attach")}>
          <MobileSheetRow icon="camera" label={t("chat.chatInput.actions.takePhoto")} testID={part("camera")} onPress={() => closeAnd("cancel", props.filePicker?.handlePickCameraPhoto, false)} />
          <MobileSheetRow icon="attachment-2" label={t("chat.chatInput.actions.attachFiles")} testID={part("files")} onPress={() => closeAnd("cancel", props.filePicker?.handlePickLocalFiles)} />
          <Each of={repositories()} key={() => "repository"}>
            {(descriptor) => <MobileSheetRow
              leading={<ProviderIcon descriptor={descriptor()} className="size-4 shrink-0 text-muted-foreground" />}
              label={t(`chat.chatInput.actions.linkRepositoryItem.${descriptor().terminology.changeRequest}`, { provider: descriptor().label })}
              testID={part("repository")}
              onPress={() => closeAnd("skip", attach()?.openGitHubPicker)}
            />}
          </Each>
          <Each of={attach()?.trackerPickers ?? []} key={(picker) => picker.provider}>
            {(picker) => <MobileSheetRow icon={picker().icon} label={picker().label} testID={part(`tracker-${picker().provider}`)} onPress={() => closeAnd("skip", picker().open)} />}
          </Each>
          <Each of={attach()?.guestAttachItems ?? []} key={(item) => item.id}>
            {(item) => <MobileSheetRow
              leading={<GuestIcon icon={item().icon} iconSrc={item().iconSrc} class="size-4 shrink-0 text-muted-foreground" />}
              label={item().name}
              testID={part(`guest-${item().id}`)}
              onPress={() => {
                const id = item().id;
                const open = attach()?.openGuestAttach;
                closeAnd("skip", () => open?.(id));
              }}
            />}
          </Each>
        </MobileOverlayPanel>
      ) : null}
      {() => {
        const target = draftTarget();
        return target ? <MobileDraftTargetSheets {...target} /> : null;
      }}
      {props.newSpace ? <NewSpaceDialog {...props.newSpace} /> : null}
      {props.newWorktree ? <NewWorktreeDialog {...props.newWorktree} /> : null}
    </>
  );
}
