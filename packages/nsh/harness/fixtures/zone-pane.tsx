import { cleanup, signal, Text, View } from "nsh";

import { t } from "../../src/lib/i18n";
import { ClockPaused } from "../../src/ui/clock";
import { PauseClock } from "../../src/ui/pause-clock";
import { DockedPanelSurfaceContext, useZoneInert, useZoneInteractive, ZoneClosingContext, ZonePane } from "../../src/ui/zone-pane";
import {
  ZONE_PANE_CONTROL_CLASS, ZONE_PANE_GUEST_HIDDEN_CLASS, ZONE_PANE_RTL_TITLE, ZONE_PANE_TEXT_CLASS,
  zonePaneFrames, zonePaneStates,
} from "../../src/ui/zone-pane.states";
import { probe } from "../probe";

type State = (typeof zonePaneStates)[number];

function PaneContent({ state }: { state: State }) {
  const closing = ZoneClosingContext();
  const docked = DockedPanelSurfaceContext();
  if (state.content === "empty") return null;
  if (state.content === "guest") return <GuestAction id={state.id} />;
  if (state.content === "description") {
    return <Text testID={`${state.id}-label`} class={ZONE_PANE_TEXT_CLASS}>{t("contextPanel.editorEmpty.description")}</Text>;
  }
  if (!state.props.className) {
    return <Text testID={`${state.id}-label`} class={ZONE_PANE_TEXT_CLASS}>{t("contextPanel.editorEmpty.title")}</Text>;
  }
  return (
    <>
      <View
        testID={`${state.id}-${docked ? "docked" : "floating"}-${useZoneInteractive() ? "interactive" : "noninteractive"}-${closing() ? "closing" : "settled"}-${ClockPaused() ? "paused" : "running"}`}
        class="size-2 shrink-0 bg-primary"
      />
      <Text testID={`${state.id}-label`} class={state.content === "rtl" ? `${ZONE_PANE_TEXT_CLASS} min-w-0 flex-1` : ZONE_PANE_TEXT_CLASS}>
        {state.content === "rtl" ? ZONE_PANE_RTL_TITLE : t("contextPanel.editorEmpty.title")}
      </Text>
    </>
  );
}

function GuestAction({ id }: { id: string }) {
  const activated = signal(false);
  const record = probe(`${id}-action`);
  probe(`${id}-mount`)();
  cleanup(probe(`${id}-unmount`));

  return (
    <View
      testID={`${id}-action`}
      role="button"
      accessibilityLabel={t("walkthrough.action.refresh")}
      disabled={useZoneInert()}
      class={ZONE_PANE_CONTROL_CLASS}
      onPress={() => {
        record();
        activated.set(true);
      }}
    >
      <Text class={ZONE_PANE_TEXT_CLASS}>{t("walkthrough.action.refresh")}</Text>
      {activated() ? <View testID={`${id}-activated`} class="absolute end-1 top-1 size-1 bg-primary" /> : null}
    </View>
  );
}

export function ZonePaneFixture() {
  const revealed = signal(false);
  const recordToggle = probe("zone-pane-toggle");

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      <View
        testID="zone-pane-toggle"
        role="button"
        accessibilityLabel={t(revealed() ? "dialog.common.actions.close" : "chat.autoReview.actions.open")}
        class={ZONE_PANE_CONTROL_CLASS}
        onPress={() => {
          recordToggle();
          revealed.set(!revealed());
        }}
      >
        <Text class={ZONE_PANE_TEXT_CLASS}>
          {t(revealed() ? "dialog.common.actions.close" : "chat.autoReview.actions.open")}
        </Text>
      </View>
      <View class="flex-row items-start gap-3">
        {zonePaneFrames.map(({ zone, width, direction }) => (
          <View testID={`zone-pane-${zone}-frame`} class={zone === "right" ? "relative h-[88px] gap-2" : "gap-2"} style={{ width, direction }}>
            {zonePaneStates.filter((state) => state.props.zone === zone).map((state) => {
              const guestHidden = () => state.startShown !== undefined && state.startShown === revealed();
              return (
                <PauseClock paused={state.parentPaused === true}>
                  <ZonePane
                    {...state.props}
                    testID={state.id}
                    className={guestHidden()
                      ? `${state.props.className}${ZONE_PANE_GUEST_HIDDEN_CLASS}` : state.props.className}
                    inert={state.content === "guest" ? guestHidden() : state.props.inert}
                  >
                    <PaneContent state={state} />
                    {state.startShown === false && revealed() ? <View testID="zone-pane-guest-revealed" class="size-2 bg-primary" /> : null}
                  </ZonePane>
                </PauseClock>
              );
            })}
          </View>
        ))}
      </View>
    </View>
  );
}
