import { host, signal, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { MobileBrowserSurface } from "../../src/ui/mobile-browser-surface";
import { defaultBrowserSurfaceState, mobileBrowserSurfaceStates } from "../../src/ui/mobile-browser-surface.states";
import { probe } from "../probe";

export function MobileBrowserSurfaceFixture() {
  const state = mobileBrowserSurfaceStates.find(({ id }) => id === (host.params.state ?? defaultBrowserSurfaceState));
  const translated = host.params.locale === "ar";
  const ready = signal(!translated);
  if (translated) void showLocale("ar").then(() => ready.set(true));
  return (
    <View testID="fixture" class="self-start items-start bg-background p-4 text-foreground">
      {ready() && state ? (
        <View testID={`${state.id}-frame`} class="relative" style={{ width: state.width, height: state.height, direction: state.direction }}>
          <MobileBrowserSurface
            testID={state.id}
            visible={state.visible}
            effectiveDirectory={state.effectiveDirectory}
            draftSpace={state.draftSpace}
            previewIsolation={state.previewIsolation}
            registerBackHandler={(handler) => probe(`${state.id}:back:${handler ? "set" : "clear"}`)()}
          />
        </View>
      ) : null}
    </View>
  );
}
