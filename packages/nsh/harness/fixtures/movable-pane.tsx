import { cleanup, effect, host, platform, signal, Text, View } from "nsh";
import type { Accessor, Bounds } from "nsh";
import { Input } from "nsh/base";

import { t } from "../../src/lib/i18n";
import { MovablePane } from "../../src/ui/movable-pane";
import {
  fixtureHeight, fixtureWidth, frameHeight, frameInset, frameTop, movablePaneStates,
  nextZone, paneHeight, rtlFileName, zonePlacement,
} from "../../src/ui/movable-pane.states";
import type { MovablePaneState } from "../../src/ui/movable-pane.states";
import { probe } from "../probe";

function Draft(props: { id: string; onSubmit: () => void }) {
  effect(probe("draft:mount"));
  cleanup(probe("draft:unmount"));
  return (
    <Input
      testID={`${props.id}-draft`}
      role="textbox"
      accessibilityLabel={t("layout.mainTab.chat")}
      defaultValue=""
      submitBehavior="submit"
      onSubmit={props.onSubmit}
      class="h-6 border-0 bg-transparent p-0 text-sm leading-5 text-foreground"
    />
  );
}

function PaneFixture(props: { state: MovablePaneState; index: number; leftAvailable: Accessor<boolean>; waitForLeft: boolean }) {
  const { state, index } = props;
  const zone = signal(state.content === "draft" && props.waitForLeft ? "left" : state.zone);
  const mounted = signal(true);
  const live = state.content === "draft";
  const moved = probe("draft:move");
  const place = (name: MovablePaneState["zone"]): Bounds => {
    const { column, span, top } = zonePlacement(name);
    const start = state.direction === "rtl" ? 1 - column - span : column;
    return {
      origin: { x: frameInset + start * state.width, y: frameTop(index) + top },
      size: { width: span * state.width, height: paneHeight },
    };
  };
  const left = place("left");
  const right = place("right");
  const bottom = place("bottom");
  const onSubmit = () => {
    moved();
    zone.update(nextZone);
  };
  const close = probe("pane:close");
  const text = () => state.content === "title"
    ? t("layout.mainTab.chat")
    : state.content === "instructions" ? t("chat.chatInput.placeholder.chat") : rtlFileName;

  return (
    <>
      {live ? (
        <View
          testID="movable-pane-close"
          role="button"
          accessibilityLabel={t("contextPanel.actions.closePanel")}
          disabled={!mounted()}
          onPress={() => {
            close();
            mounted.set(false);
          }}
          class="absolute left-[168px] top-4 h-8 w-32 items-center justify-center rounded bg-muted/30 hover:bg-muted/50 active:bg-muted/70 disabled:opacity-50"
        >
          <Text>{t("contextPanel.actions.closePanel")}</Text>
        </View>
      ) : null}
      {mounted() ? (
        <MovablePane zone={zone()} zoneHosts={{ left: props.leftAvailable() ? left : null, right, bottom }}>
          {state.content === "empty" ? null : (
            <View
              testID={state.id}
              class="h-full justify-center bg-muted/30 ps-2 pe-2"
              style={{ direction: state.direction }}
            >
              {live ? <Draft id={state.id} onSubmit={onSubmit} /> : <Text class="text-start">{text()}</Text>}
            </View>
          )}
        </MovablePane>
      ) : null}
    </>
  );
}

export function MovablePaneFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const waitForLeft = host.params.state === "movable-pane-initially-missing";
  const leftAvailable = signal(!waitForLeft);
  const attach = probe("host:attach");
  const detach = probe("host:detach");
  const hostLabel = () => t(leftAvailable() ? "contextPanel.actions.collapsePanel" : "contextPanel.actions.expandPanel");
  return (
    <View
      testID="fixture"
      class="relative self-start bg-background text-sm leading-5 text-foreground antialiased"
      style={{ width: fixtureWidth, height: fixtureHeight }}
    >
      {movablePaneStates.map((state, index) => (
        <View
          testID={`${state.id}-frame`}
          class="absolute bg-muted/30"
          style={{ left: frameInset, top: frameTop(index), width: state.width, height: frameHeight, direction: state.direction }}
        />
      ))}
      {movablePaneStates.map((state, index) => (
        <PaneFixture state={state} index={index} leftAvailable={leftAvailable} waitForLeft={waitForLeft} />
      ))}
      <View
        testID="movable-pane-toggle-host"
        role="button"
        accessibilityLabel={hostLabel()}
        onPress={() => {
          const available = leftAvailable();
          if (available) detach();
          else attach();
          leftAvailable.set(!available);
        }}
        class="absolute left-4 top-4 h-8 w-36 items-center justify-center rounded bg-muted/30 hover:bg-muted/50 active:bg-muted/70"
      >
        <Text>{hostLabel()}</Text>
      </View>
    </View>
  );
}
