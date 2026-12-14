import type { JSX } from "nsh";

import { clampGitSidebarWidth, DEFAULT_GIT_SIDEBAR_WIDTH, useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { cx } from "./class-names";
import { ResizableSidebarColumn } from "./resizable-sidebar-column";

export type GitSidebarColumnProps = {
  className?: string;
  class?: string;
  children: JSX.Element;
  containerWidth?: number;
  testID?: string;
};

const MIN_DIFF_WIDTH = 360;
const MIN_SIDEBAR_WIDTH = 200;

export function GitSidebarColumn(props: GitSidebarColumnProps) {
  const storedWidth = select(useUIStore, (state) => state.gitSidebarWidth);
  const widthLimitClass = () => {
    const available = props.containerWidth ?? 0;
    if (available <= 0) return undefined;
    const maxWidth = Math.max(MIN_SIDEBAR_WIDTH, available - MIN_DIFF_WIDTH);
    return `max-w-[${maxWidth}px]`;
  };

  return (
    <ResizableSidebarColumn
      testID={props.testID}
      gripTestID={props.testID ? `${props.testID}-grip` : undefined}
      width={storedWidth()}
      onWidthChange={(width) => useUIStore.getState().setGitSidebarWidth(width)}
      clamp={clampGitSidebarWidth}
      defaultWidth={DEFAULT_GIT_SIDEBAR_WIDTH}
      minWidth={MIN_SIDEBAR_WIDTH}
      minContentWidth={MIN_DIFF_WIDTH}
      containerWidth={props.containerWidth}
      label={t("gitView.sidebar.resizeAria")}
      class={cx("shrink-0 border-e border-oc-edge-muted", widthLimitClass(), props.className ?? props.class)}
    >
      {props.children}
    </ResizableSidebarColumn>
  );
}
