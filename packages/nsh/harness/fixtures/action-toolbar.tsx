import { View } from "nsh";
import { ActionToolbar } from "../../src/ui/action-toolbar/action-toolbar";
import { toolbarActions, toolbarWidths } from "../../src/ui/action-toolbar/action-toolbar.states";
import { probe } from "../probe";

export function ActionToolbarFixture() {
  return <View testID="fixture" class="self-start gap-4 p-4 bg-background text-foreground">
    {toolbarWidths.map(width => <View testID={`row-${width}`} style={{ width }}>
      <ActionToolbar fold moreLabel="More actions" groups={[toolbarActions.map(a => ({
        ...a, id: `${a.id}-${width}`, onSelect: probe(`${a.id}:direct`), onMenuSelect: probe(`${a.id}:menu`),
      }))]} />
    </View>)}
  </View>;
}
