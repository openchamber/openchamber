import { signal } from "nsh";
import type { Accessor } from "nsh";

import { useSourceControlProviderRegistry } from "@/lib/source-control/providers/registry";

import { select } from "../../state/bind";
import { repositoryDescriptorOf } from "../../ui/composer-attachment-controls";
import { renderComposerDialogs } from "../../ui/render-composer-dialogs";

type AttachSheetHost = {
  repositoryProvider: Accessor<string | null | undefined>;
  pickFiles: () => void;
  pickPhoto: () => void;
  openGitHubPicker: () => void;
  dropFocusReturn: () => void;
};

export function createAttachSheet(host: AttachSheetHost) {
  const open = signal(false);
  const providers = select(useSourceControlProviderRegistry, (state) => state.byId);

  return {
    open,
    show: () => open.set(true),
    view: () => renderComposerDialogs({
      testID: "composer-dialogs",
      mobile: true,
      filePicker: { handlePickLocalFiles: host.pickFiles, handlePickCameraPhoto: host.pickPhoto },
      mobileAttach: {
        get open() { return open(); },
        setOpen: open.set,
        cancelOverlayCloseRestore: host.dropFocusReturn,
        skipNextOverlayCloseRestore: host.dropFocusReturn,
        get repositoryDescriptor() { return repositoryDescriptorOf(providers(), host.repositoryProvider()); },
        openGitHubPicker: host.openGitHubPicker,
        trackerPickers: [],
        guestAttachItems: [],
        openGuestAttach: () => undefined,
      },
    }),
  };
}
