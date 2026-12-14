import { host, platform, View } from "nsh";

import { Icon } from "../../src/ui/icon";
import { TerminalTabsBar } from "../../src/ui/terminal-tabs-bar";
import { terminalTabsBarDeviceVariant, terminalTabsBarStates } from "../../src/ui/terminal-tabs-bar.states";
import { probe } from "../probe";

export function TerminalTabsBarFixture() {
  const device = terminalTabsBarDeviceVariant(String(host.params.device ?? ""), String(host.params.unit ?? ""))?.facts;
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {terminalTabsBarStates.map((state) => (
        <View testID={`${state.id}-frame`} class="flex-row items-center" style={{ width: state.width, height: state.height, direction: state.direction }}>
          <TerminalTabsBar
            testID={state.id}
            tabs={state.tabs.map((tab) => ({ ...tab, icon: () => <Icon name="terminal-box" class="size-4" /> }))}
            activeId={state.activeId}
            inPanelHeader={state.inPanelHeader}
            device={device}
            onSelect={(id) => probe(`${state.id}:select:${id}`)()}
            onClose={(id) => probe(`${state.id}:close:${id}`)()}
            onReorder={(id, over) => probe(`${state.id}:reorder:${id}:${over}`)()}
            onRename={(id) => probe(`${state.id}:rename:${id}`)()}
            onCreate={probe(`${state.id}:create`)}
          />
        </View>
      ))}
    </View>
  );
}
