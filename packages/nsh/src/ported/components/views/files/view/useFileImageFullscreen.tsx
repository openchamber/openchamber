import React from "react";
import type { ViewRef } from "nsh";

import type { useFileKinds } from "@/components/views/files/view/useFileKinds";
import type { useFileTabs } from "@/components/views/files/view/useFileTabs";
import { registerCloseTabTarget } from "@/lib/closeTabTarget";
import { useTabletLayout } from "@/lib/device";

// The same decision React's hook makes inline on every render, as one function
// so it can be checked without hosting the hook.
export const fileImageFullscreenState = ({ requested, isMobile, tabletLayout, visible, hasSelectedFile, isSelectedImage, isSvgSource }: {
  requested: boolean;
  isMobile: boolean;
  tabletLayout: boolean;
  visible: boolean;
  hasSelectedFile: boolean;
  isSelectedImage: boolean;
  isSvgSource: boolean;
}) => {
  const imagePreview = isSelectedImage && !isSvgSource;
  const allowed = (!isMobile || tabletLayout) && visible;
  const available = allowed && hasSelectedFile && imagePreview;
  const keep = allowed && (!hasSelectedFile || isSelectedImage);
  return { available, keep, open: requested && keep };
};

// registerCloseTabTarget ranks targets by the last pointer or focus inside their
// DOM area; a ViewRef is no Element and NSH fires neither event on `window`, so
// the fullscreen registers without an area. Its priority 1 still puts it before
// every priority 0 target, which is what React relies on.
const NO_DOM_AREA: { current: null } = { current: null };

export function useFileImageFullscreen({ fileKinds, tabs, isMobile, visible }: {
  fileKinds: Pick<ReturnType<typeof useFileKinds>, "isSelectedImage" | "isSvgSource">;
  tabs: Pick<ReturnType<typeof useFileTabs>, "selectedFile">;
  isMobile: boolean;
  visible: boolean;
}) {
  const { enabled: tabletLayout } = useTabletLayout();
  const [requested, setRequested] = React.useState(false);
  const { available, keep, open } = fileImageFullscreenState({
    requested,
    isMobile,
    tabletLayout,
    visible,
    hasSelectedFile: Boolean(tabs.selectedFile),
    isSelectedImage: fileKinds.isSelectedImage,
    isSvgSource: fileKinds.isSvgSource,
  });
  if (requested && !keep) setRequested(false);
  // React passes this as the fullscreen container's callback ref and gets the
  // unregister back as the ref's cleanup. In NSH the fullscreen view calls it
  // with its ViewRef when it mounts and runs the returned function in its
  // `cleanup`.
  const closeTabTarget = React.useCallback((node: ViewRef | null) => (
    node ? registerCloseTabTarget(() => setRequested(false), NO_DOM_AREA, 1) : undefined
  ), []);
  return { available, open, setOpen: setRequested, closeTabTarget };
}
