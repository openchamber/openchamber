import { computed, signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { FOCUS_FILL } from "./focus";
import { Icon } from "./icon";
import { MobileOverlayPanel } from "./mobile-overlay-panel/mobile-overlay-panel";
import { MobileSheetRow } from "./mobile-sheet-list/mobile-sheet-list";

type TerminalSheetTab = {
  id: string;
  label: string;
  icon: () => JSX.Element;
  renamable: boolean;
};

export type TerminalTabsSheetProps = {
  tabs: TerminalSheetTab[];
  activeId: string | null;
  onSelect: (tabId: string) => void;
  onClose: (tabId: string) => void;
  onRename: (tabId: string) => void;
  onCreate: () => void;
  defaultOpen?: boolean;
  testID?: string;
};

const ROW_ACTION_CLASS = `h-9 w-9 p-0 text-muted-foreground hover:bg-interactive-hover hover:text-surface-elevated-foreground ${FOCUS_FILL}`;

export function TerminalTabsSheet(props: TerminalTabsSheetProps) {
  const open = signal(props.defaultOpen ?? false);
  const activeTab = computed(() => props.tabs.find((tab) => tab.id === props.activeId) ?? props.tabs[0]);
  const title = () => t("terminalView.tabs.sheetTitle");
  const label = () => activeTab()?.label ?? title();
  const multiple = () => props.tabs.length > 1;
  const dismiss = () => open.set(false);
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;

  return (
    <>
      <View
        testID={props.testID}
        role="button"
        accessibilityLabel={multiple() ? `${label()} ${props.tabs.length}` : label()}
        accessibilityState={{ expanded: open(), hasPopup: true }}
        onPress={() => open.set(true)}
        class={`h-8 min-w-0 max-w-full shrink flex-row items-center gap-1.5 rounded-[7px] px-2 text-foreground active:bg-interactive-hover ${FOCUS_FILL}`}
      >
        {activeTab() ? <View class="shrink-0 flex-row items-center">{activeTab()?.icon()}</View> : null}
        <Text class="min-w-0 shrink truncate text-[12px] leading-[17px]" style={{ writingDirection: "auto" }}>{label()}</Text>
        {multiple() ? (
          <View testID={id("count")} class="h-5 min-w-5 shrink-0 items-center justify-center rounded-[7px] bg-interactive-hover px-1 text-foreground">
            <Text class="text-[12px] leading-[17px] font-medium tabular-nums">{props.tabs.length}</Text>
          </View>
        ) : null}
        <Icon name="arrow-down-s" class="size-4 text-muted-foreground" />
      </View>
      <MobileOverlayPanel
        open={open() && props.tabs.length > 0}
        title={title()}
        onClose={dismiss}
        closeLabel={t("dialog.common.actions.close")}
        footer={
          <MobileSheetRow
            testID={id("create")}
            icon="add"
            label={t("contextTooltips.terminalBrowser.terminal.newTab")}
            onPress={() => {
              dismiss();
              props.onCreate();
            }}
          />
        }
      >
        {props.tabs.map((tab) => (
          <MobileSheetRow
            testID={id(`select-${tab.id}`)}
            rowTestID={id(`row-${tab.id}`)}
            selected={tab.id === activeTab()?.id}
            leading={<View class="shrink-0 flex-row items-center">{tab.icon()}</View>}
            label={tab.label}
            labelDirection="auto"
            onPress={() => {
              dismiss();
              props.onSelect(tab.id);
            }}
            action={
              <>
                {tab.renamable ? (
                  <Button
                    testID={id(`rename-${tab.id}`)}
                    variant="ghost"
                    size="icon"
                    class={ROW_ACTION_CLASS}
                    accessibilityLabel={t("terminalView.tabs.menu.rename")}
                    onPress={() => {
                      dismiss();
                      props.onRename(tab.id);
                    }}
                  >
                    <Icon name="edit" class="size-4" />
                  </Button>
                ) : null}
                <Button
                  testID={id(`close-${tab.id}`)}
                  variant="ghost"
                  size="icon"
                  class={ROW_ACTION_CLASS}
                  accessibilityLabel={t("terminalView.tabs.closeTabTitle")}
                  onPress={() => props.onClose(tab.id)}
                >
                  <Icon name="close" class="size-4" />
                </Button>
              </>
            }
          />
        ))}
      </MobileOverlayPanel>
    </>
  );
}
