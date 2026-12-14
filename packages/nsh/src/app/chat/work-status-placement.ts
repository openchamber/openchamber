import { signal } from "nsh";

import { WORK_STATUS_REQUIRED_ROW_WIDTH } from "../../ported/components/chat/work-status/useWorkStatusVisibility";

export const chatAreaWidth = signal<number | null>(null);

export type WorkStatusPlacementInput = {
    areaWidth: number | null;
  isMobile: boolean;
  isVSCode: boolean;
  pinned: boolean;
  miniChat: boolean;
  enabled: boolean;
  overlayOpen: boolean;
  contextOpen: boolean;
  contextWidth: number;
  contextExpanded: boolean;
};

export type WorkStatusPlacement = {
  mountable: boolean;
  fits: boolean;
  showPanel: boolean;
  overlayMountable: boolean;
  showOverlay: boolean;
  reserved: boolean;
  besidePanel: boolean;
};

export function resolveWorkStatusPlacement(input: WorkStatusPlacementInput): WorkStatusPlacement {
  const width = input.areaWidth;
  const roomy = !input.isMobile && width !== null && width >= WORK_STATUS_REQUIRED_ROW_WIDTH;
  const besidePanel = roomy && width !== null && width >= WORK_STATUS_REQUIRED_ROW_WIDTH + input.contextWidth && !input.contextExpanded;
  const fitsHere = input.contextOpen && !input.isVSCode ? besidePanel : roomy;
  const mountable = !input.isMobile && !input.pinned && !input.miniChat;
  const overlayMountable = mountable && input.enabled && !fitsHere;
  return {
    mountable,
    fits: mountable && fitsHere,
    showPanel: mountable && input.enabled && fitsHere,
    overlayMountable,
    showOverlay: overlayMountable && input.overlayOpen,
    reserved: mountable && input.enabled && roomy,
    besidePanel,
  };
}
