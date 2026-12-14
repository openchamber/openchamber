import { View } from "nsh";

import { BrowserToolbar } from "../../src/ui/browser-toolbar";
import { browserToolbarStates } from "../../src/ui/browser-toolbar.states";
import { probe } from "../probe";

export function BrowserToolbarFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {browserToolbarStates.map(({ id, width, direction, home, extras, zoomReset, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <BrowserToolbar
            testID={id}
            {...props}
            onAddressChange={(value) => probe(`${id}:address:${value}`)()}
            onSubmit={(value) => probe(`${id}:submit:${value}`)()}
            onForgetSuggestion={(url) => probe(`${id}:forget:${url}`)()}
            onHome={home ? probe(`${id}:home`) : undefined}
            onBack={probe(`${id}:back`)}
            onForward={probe(`${id}:forward`)}
            onReload={probe(`${id}:reload`)}
            onOpenExternal={probe(`${id}:external`)}
            onAnnotate={extras ? probe(`${id}:annotate`) : undefined}
            onToggleDeviceBar={extras ? probe(`${id}:device`) : undefined}
            onOpenDevTools={extras ? probe(`${id}:devtools`) : undefined}
            onHardReload={extras ? probe(`${id}:hard-reload`) : undefined}
            onZoomIn={extras ? probe(`${id}:zoom-in`) : undefined}
            onZoomOut={extras ? probe(`${id}:zoom-out`) : undefined}
            onZoomReset={zoomReset ? probe(`${id}:zoom-reset`) : undefined}
            onClearCache={extras ? probe(`${id}:clear-cache`) : undefined}
            onClearCookies={extras ? probe(`${id}:clear-cookies`) : undefined}
          />
        </View>
      ))}
    </View>
  );
}
