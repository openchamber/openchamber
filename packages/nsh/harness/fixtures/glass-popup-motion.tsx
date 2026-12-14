import { host, platform, signal, Text, View } from "nsh";
import type { AnimatedValue } from "nsh";

import { t } from "../../src/lib/i18n";
import {
  GLASS_POPUP_RTL_SAMPLE,
  GLASS_POPUP_TEXT,
  glassPopupMotionStates,
  type GlassPopupMotionState,
} from "../../src/ui/glass-popup-motion.states";
import { GlassPopupMotion } from "../../src/ui/glass-popup-motion";
import { probe } from "../probe";

const CONTROL = "h-7 w-full flex-row items-center rounded-md px-2 text-[14px] leading-5 text-foreground hover:bg-interactive-hover active:bg-interactive-active";

function MotionFrame(state: GlassPopupMotionState) {
  const { id } = state;
  const open = signal(state.open === true);
  const exited = signal(!open());
  const toggle = () => {
    probe(`${id}:toggle`)();
    exited.set(false);
    open.set(!open());
  };
  const close = () => {
    probe(`${id}:close`)();
    open.set(false);
  };
  const label = () => state.content === "rtl"
    ? GLASS_POPUP_RTL_SAMPLE
    : t(state.content === "long" ? GLASS_POPUP_TEXT.long : GLASS_POPUP_TEXT.title);
  const renderGlass = (opacity: AnimatedValue) => (
    <View testID={`${id}-glass`} class="w-full gap-1 rounded-xl bg-muted py-2 ps-3 pe-2" style={{ opacity }}>
      <Text testID={`${id}-label`} class="text-start text-[14px] leading-5">{label()}</Text>
      <If when={state.interactive}>
        <View
          testID={`${id}-close`}
          role="button"
          accessibilityLabel={t(GLASS_POPUP_TEXT.close)}
          class={CONTROL}
          onPress={close}
        >
          <Text>{t(GLASS_POPUP_TEXT.close)}</Text>
        </View>
        <View
          testID={`${id}-disabled`}
          role="button"
          accessibilityLabel={t(GLASS_POPUP_TEXT.disabled)}
          class={CONTROL}
          disabled
          onPress={probe(`${id}:disabled`)}
        >
          <Text>{t(GLASS_POPUP_TEXT.disabled)}</Text>
        </View>
      </If>
    </View>
  );
  return (
    <View testID={`${id}-frame`} class="relative gap-1" style={{ width: state.width, direction: state.direction }}>
      <If when={state.interactive}>
        <View
          testID={`${id}-toggle`}
          role="button"
          accessibilityLabel={t(GLASS_POPUP_TEXT.title)}
          accessibilityState={{ expanded: open() }}
          class={CONTROL}
          onPress={toggle}
        >
          <Text>{t(GLASS_POPUP_TEXT.title)}</Text>
        </View>
        <If when={exited()}>
          <View testID={`${id}-exited`} class="absolute end-0 top-0 size-px" />
        </If>
      </If>
      <GlassPopupMotion
        testID={id}
        className="w-full origin-bottom"
        pace={state.pace}
        open={open()}
        renderGlass={state.content === "empty" ? undefined : renderGlass}
        onExitComplete={() => exited.set(true)}
      />
    </View>
  );
}

export function GlassPopupMotionFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {glassPopupMotionStates.map((state) => <MotionFrame {...state} />)}
    </View>
  );
}
