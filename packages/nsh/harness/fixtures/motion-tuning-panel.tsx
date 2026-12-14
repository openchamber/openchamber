import { batch, host, keymap, signal, Text, View } from "nsh";

import { showLocale, t } from "../../src/lib/i18n";
import { MotionTuningPanel } from "../../src/ui/motion-tuning-panel";
import type { MotionTuningPanelProps } from "../../src/ui/motion-tuning-panel";
import { MOTION_FRAME_HEIGHT, motionTuningPanelStates } from "../../src/ui/motion-tuning-panel.states";
import { probe } from "../probe";

function handlers(id: string): MotionTuningPanelProps {
  return {
    onApplyTuning: (tuning, persist) => {
      probe(`${id}:apply:${persist}`)();
      const { popup, layout } = tuning.springs;
      probe(`${id}:tuning:${popup.duration}:${popup.bounce}:${layout.duration}:${layout.bounce}:${tuning.popupExitMs}`)();
    },
    onResetTuning: probe(`${id}:reset`),
    onOpenChange: (open) => probe(`${id}:open:${open}`)(),
  };
}

export function MotionTuningPanelFixture() {
  if (host.params.standalone === "true") {
    const id = "motion-tuning-panel-closed";
    return (
      <View testID="fixture" class="relative w-[304px]" style={{ height: MOTION_FRAME_HEIGHT }}>
        <MotionTuningPanel testID={id} {...handlers(id)} />
      </View>
    );
  }

  void showLocale("uk");
  const frames = motionTuningPanelStates.map((state) => ({ ...state, visible: signal(state.props.open) }));
  const toggle = () => batch(() => {
    for (const { visible } of frames) visible.set(!visible());
  });
  keymap.bind({ "ctrl+alt+m": toggle, "cmd+alt+m": toggle }, { when: "always", repeat: true });

  return (
    <View testID="fixture" class="self-start flex-row gap-2 bg-background p-2 pe-16 text-foreground antialiased">
      {frames.map(({ id, width, direction, props, visible }) => {
        const callbacks = handlers(id);
        return (
          <View testID={`${id}-frame`} class="relative shrink-0" style={{ width, height: MOTION_FRAME_HEIGHT, direction }}>
            {props.initialTuning ? (
              <Text testID={`${id}-caption`} class="absolute top-0 start-4 text-[12px] leading-[17px] text-muted-foreground">
                {t("common.language.ukrainian")}
              </Text>
            ) : null}
            <MotionTuningPanel
              {...callbacks}
              initialTuning={props.initialTuning}
              testID={id}
              open={visible()}
              onOpenChange={(next) => {
                callbacks.onOpenChange?.(next);
                visible.set(next);
              }}
            />
          </View>
        );
      })}
    </View>
  );
}
