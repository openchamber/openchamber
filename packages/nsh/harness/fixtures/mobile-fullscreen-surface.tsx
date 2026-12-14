import { host, platform, signal, Text, View, windowSize } from "nsh";

import { direction, showLocale, t } from "../../src/lib/i18n";
import { Input } from "../../src/ui/input/input";
import { MobileFullscreenSurface } from "../../src/ui/mobile-fullscreen-surface";
import { mobileFullscreenSurfaceInsets, mobileFullscreenSurfaceState, surfaceCopy } from "../../src/ui/mobile-fullscreen-surface.states";
import { probe } from "../probe";

export function MobileFullscreenSurfaceFixture() {
  const state = mobileFullscreenSurfaceState(String(host.params.state ?? host.params.case ?? host.params.unit));
  const open = signal(state.open);
  const localized = signal(state.locale === undefined);
  const close = probe(`${state.id}-dismiss`);
  const show = probe(`${state.id}-open`);

  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  if (state.locale) void showLocale(state.locale).then((loaded) => localized.set(loaded));

  return (
    <View testID="fixture" class="h-full w-full items-start bg-background text-foreground antialiased" style={{ direction: direction() }}>
      <View
        testID={`${state.id}-open`}
        role="button"
        accessibilityLabel={t(surfaceCopy.open)}
        accessibilityElementsHidden={open()}
        class="h-8 w-40 items-center justify-center bg-background"
        onPress={() => {
          show();
          open.set(true);
        }}
      >
        <Text class="text-[13.5px] leading-[20px]">{t(surfaceCopy.open)}</Text>
      </View>
      {localized() ? (
        <MobileFullscreenSurface
          testID={state.id}
          open={open()}
          onClose={() => {
            close();
            open.set(false);
          }}
          variant={state.variant}
          dialogAlign={state.dialogAlign}
          chatInsets={mobileFullscreenSurfaceInsets(state, windowSize().width)}
          ariaLabel={t(surfaceCopy.title)}
          headerless={state.headerless}
          noHeaderBorder={state.noHeaderBorder}
          disableEscapeDismiss={state.disableEscapeDismiss}
          title={state.empty ? undefined : state.nodeHeader
            ? <Text testID={`${state.id}-title`} role="header" class="text-[14px] leading-5 font-semibold">{t(surfaceCopy.title)}</Text>
            : t(state.longTitle ? surfaceCopy.longTitle : surfaceCopy.title)}
          subtitle={state.empty ? undefined : state.nodeHeader
            ? <Text testID={`${state.id}-subtitle`} class="text-[13px] leading-5 text-muted-foreground">{t(surfaceCopy.subtitle)}</Text>
            : t(state.longTitle ? surfaceCopy.longSubtitle : surfaceCopy.subtitle)}
          trailing={state.empty ? undefined : (
            <View
              testID={`${state.id}-trailing`}
              role="button"
              accessibilityLabel={t(surfaceCopy.trailing)}
              class="h-8 w-20 items-center justify-center"
              captureKeys={state.childHandlesEscape ? ["escape"] : undefined}
              onKeyDown={(event) => {
                if (state.childHandlesEscape && event.key === "Escape") probe(`${state.id}-handled`)();
              }}
              onPress={probe(`${state.id}-trailing`)}
            >
              <Text class="text-[13.5px] leading-[20px]">{t(surfaceCopy.trailing)}</Text>
            </View>
          )}
        >
          {state.empty ? null : (
            <View class="items-start gap-2 p-4">
              <Text testID={`${state.id}-body`} class="text-[14px] leading-5">{t(surfaceCopy.content)}</Text>
              {state.hasField ? <Input testID={`${state.id}-field`} label={t(surfaceCopy.subtitle)} /> : null}
              <View
                testID={`${state.id}-action`}
                role="button"
                accessibilityLabel={t(surfaceCopy.action)}
                class="h-8 w-40 items-center justify-center"
                onPress={probe(`${state.id}-action`)}
              >
                <Text class="text-[13.5px] leading-[20px]">{t(surfaceCopy.action)}</Text>
              </View>
              <View
                testID={`${state.id}-disabled`}
                role="button"
                accessibilityLabel={t(surfaceCopy.disabled)}
                class="h-8 w-40 items-center justify-center"
                disabled
                onPress={probe(`${state.id}-disabled`)}
              >
                <Text class="text-[13.5px] leading-[20px]">{t(surfaceCopy.disabled)}</Text>
              </View>
            </View>
          )}
        </MobileFullscreenSurface>
      ) : null}
    </View>
  );
}
