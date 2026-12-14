import { View } from "nsh";

import { BrowserPane } from "../../src/ui/browser-pane";
import { BROWSER_PANE_DIRECTORY, BROWSER_PANE_FRAME, BROWSER_PANE_ID, BROWSER_PANE_TAB } from "../../src/ui/browser-pane.states";
import { probe } from "../probe";

export function BrowserPaneFixture() {
  return (
    <View testID="fixture" class="self-start bg-background text-foreground antialiased">
      <View testID={`${BROWSER_PANE_ID}-frame`} class="relative" style={BROWSER_PANE_FRAME}>
        <BrowserPane
          testID={BROWSER_PANE_ID}
          initialUrl=""
          directory={BROWSER_PANE_DIRECTORY}
          siteDirectory={BROWSER_PANE_DIRECTORY}
          tabID={BROWSER_PANE_TAB}
          ownerSessionId={null}
          visible
          onOpenExternal={(url) => probe(`external:${url}`)()}
        />
      </View>
    </View>
  );
}
