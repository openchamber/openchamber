import React from "react";

import type { useFileKinds } from "@/components/views/files/view/useFileKinds";
import type { useFileTabs } from "@/components/views/files/view/useFileTabs";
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
  return { available, open, setOpen: setRequested };
}
