import { mount, Text, View } from "nsh";

import { Button } from "../../src/ui/button";
import { HoverableTooltip } from "../../src/ui/hoverable-tooltip";
import { PanelViewHeader } from "../../src/ui/panel-view-header";
import { rowTooltip } from "../../src/ui/row-tooltip";
import { SettingsButtons } from "../../src/ui/settings-buttons";

function App() {
  return (
    <View class="size-full items-start gap-10 bg-background p-40">
      <View testID="empty" tooltip={rowTooltip("")} class="size-5" />
      <HoverableTooltip delay={100} content={() => <View class="w-[600px]"><PanelViewHeader testID="panel" title="A long title" tabs={[]} selected="" onSelect={() => {}} label="Views" /></View>}>
        <View testID="owner" class="h-6 w-20"><Text>Owner</Text></View>
      </HoverableTooltip>
      <SettingsButtons.Provider value={() => true}><Button testID="grown" size="xs" class="h-auto px-0" label="Connect" /></SettingsButtons.Provider>
      <Button testID="small" size="sm" label="Connect" />
      <Button testID="smallest" size="xs" label="Connect" />
    </View>
  );
}

mount(App);
