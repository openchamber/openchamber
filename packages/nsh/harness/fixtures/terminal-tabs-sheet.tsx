import { host, platform, signal, View } from "nsh";

import { locale, showLocale } from "../../src/lib/i18n";
import { Icon } from "../../src/ui/icon";
import { TerminalTabsSheet } from "../../src/ui/terminal-tabs-sheet";
import { terminalTabsSheetStates } from "../../src/ui/terminal-tabs-sheet.states";
import type { TerminalTabsSheetState } from "../../src/ui/terminal-tabs-sheet.states";
import { probe } from "../probe";

function SheetFrame({ state }: { state: TerminalTabsSheetState }) {
  const { id, width, direction, props } = state;
  const activeId = signal(props.activeId);
  const tabs = signal(props.tabs.map((tab) => ({ ...tab, icon: () => <Icon name={tab.icon} class="size-4" /> })));
  return (
    <View class="flex-row items-center" testID={`${id}-frame`} style={{ width, direction }}>
      <TerminalTabsSheet
        testID={id}
        defaultOpen={state.defaultOpen}
        tabs={tabs()}
        activeId={activeId()}
        onSelect={(tabId) => {
          probe(`${id}:select:${tabId}`)();
          activeId.set(tabId);
        }}
        onClose={(tabId) => {
          probe(`${id}:close:${tabId}`)();
          tabs.set(tabs().filter((tab) => tab.id !== tabId));
        }}
        onRename={(tabId) => probe(`${id}:rename:${tabId}`)()}
        onCreate={probe(`${id}:create`)}
      />
    </View>
  );
}

export function TerminalTabsSheetFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  void showLocale("uk");
  return (
    <View testID="fixture" class="flex-1 self-stretch items-start gap-3 bg-background p-4 text-foreground antialiased">
      {locale() === "uk" ? terminalTabsSheetStates.map((state) => <SheetFrame state={state} />) : null}
    </View>
  );
}
