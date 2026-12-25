import { View } from "nsh";
import type { JSX, Point } from "nsh";

import { Button } from "./button";
import { Icon } from "./icon";
import { SortableTabsStrip } from "./sortable-tabs-strip";
import type { SortableTabsStripItem, SortableTabsStripProps } from "./sortable-tabs-strip";
import { TerminalTabsSheet } from "./terminal-tabs-sheet";
import { Tooltip } from "./tooltip";
import { TabDragOutContext } from "./zone-drag";
import { t } from "../lib/i18n";

export type TerminalTabsBarDevice = {
  isMobile: boolean;
  isTablet: boolean;
  screenWidth: number;
  tabletLayout: boolean;
};

export type TerminalTabsBarProps = {
  tabs: Array<Omit<SortableTabsStripItem, "icon"> & { icon: () => JSX.Element; renamable: boolean }>;
  activeId: string | null;
  inPanelHeader: boolean;
  onSelect: (tabId: string) => void;
  onClose: (tabId: string) => void;
  onReorder: (tabId: string, overTabId: string) => void;
  onRename: (tabId: string) => void;
  onCreate: () => void;
  onTabContextMenu?: (tabId: string, point: Point) => void;
  onTabDragOut?: SortableTabsStripProps["onTabDragOut"];
  device?: TerminalTabsBarDevice;
  testID?: string;
};

const PHONE_PORTRAIT_MAX_WIDTH = 640;

const DESKTOP: TerminalTabsBarDevice = { isMobile: false, isTablet: false, screenWidth: 1280, tabletLayout: false };

export function TerminalTabsBar(props: TerminalTabsBarProps) {
  const device = () => props.device ?? DESKTOP;
  const isTouch = () => device().isMobile || device().isTablet;
  const partID = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const dragOut = TabDragOutContext();
  const newTab = () => t("contextTooltips.terminalBrowser.terminal.newTab");

  return () => {
    const { isMobile, tabletLayout, screenWidth } = device();
    if (isMobile && !tabletLayout && screenWidth < PHONE_PORTRAIT_MAX_WIDTH) {
      return (
        <View testID={props.testID} class="min-w-0 flex-1 flex-row items-center">
          <TerminalTabsSheet
            testID={partID("sheet")}
            tabs={props.tabs}
            activeId={props.activeId}
            onSelect={props.onSelect}
            onClose={props.onClose}
            onRename={props.onRename}
            onCreate={props.onCreate}
          />
        </View>
      );
    }
    return (
      <>
        <View testID={props.testID} class={`min-w-0 flex-1 ${props.inPanelHeader ? "self-stretch" : isTouch() ? "h-8" : "h-7"}`}>
          <SortableTabsStrip
            testID={partID("strip")}
            items={props.tabs.map((tab) => ({ ...tab, icon: tab.icon() }))}
            activeId={props.activeId}
            label={t("sortableTabsStrip.aria.tabs")}
            closeLabel={(label) => t("contextPanel.tab.closeTabAria", { label })}
            onSelect={props.onSelect}
            onClose={props.onClose}
            onReorder={props.onReorder}
            onTabContextMenu={isMobile ? undefined : props.onTabContextMenu}
            onTabDragOut={props.onTabDragOut ?? (dragOut ? (_id: string, isOutside: (point: Point) => boolean) => dragOut(isOutside) : undefined)}
            layoutMode="scrollable"
            variant="default"
            smallText
            tabHeight={props.inPanelHeader ? 40 : isTouch() ? 32 : 28}
            class="h-full bg-transparent"
          />
        </View>
        <Tooltip testID={partID("new-tooltip")} content={newTab()} side="bottom" triggerClass="shrink-0">
          <Button
            testID={partID("new")}
            size="xs"
            variant="ghost"
            class={`shrink-0 ${isTouch() ? "h-8 w-8 p-0" : "h-7 w-7 p-0"}`}
            onPress={props.onCreate}
            accessibilityLabel={newTab()}
          >
            <Icon name="add" class={isTouch() ? "h-[18px] w-[18px]" : "h-4 w-4"} />
          </Button>
        </Tooltip>
      </>
    );
  };
}
