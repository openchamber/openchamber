import { View } from "nsh";

import { useGuestsStore } from "@/lib/guests/store";
import type { SurfaceConnectionState } from "@/lib/guests/surface-client";

import { GuestSurfacePane } from "../../src/ui/guest-surface-pane";
import type { GuestSurfaceFrame } from "../../src/ui/guest-surface-pane";
import {
  GUEST_SURFACE_FRAME,
  guestSurfacePaneGuests,
  guestSurfacePaneStates,
  type GuestSurfacePaneState,
} from "../../src/ui/guest-surface-pane.states";
import { probe } from "../probe";

const connectionOf = (state: GuestSurfacePaneState): SurfaceConnectionState => {
  if (state.connection === "pending") return { status: "connecting" };
  if (state.connection === "lost") return { status: "reconnecting", attempt: 1 };
  return state.ended ? { status: "ended", reason: state.ended } : { status: "open" };
};

const frameOf = (state: GuestSurfacePaneState): GuestSurfaceFrame | null =>
  state.frame
    ? {
        src: `data:${GUEST_SURFACE_FRAME.mime};base64,${GUEST_SURFACE_FRAME.base64}`,
        width: GUEST_SURFACE_FRAME.width,
        height: GUEST_SURFACE_FRAME.height,
        title: state.frame.title,
        agentActive: state.frame.agentActive,
      }
    : null;

export function GuestSurfacePaneFixture() {
  useGuestsStore.setState({ guests: guestSurfacePaneGuests() });
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {guestSurfacePaneStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, height: state.height, direction: state.direction }}>
          <GuestSurfacePane
            testID={state.id}
            mode={`plugin:${state.guestId}`}
            guestActive={state.guest?.enabled === true}
            connection={connectionOf(state)}
            control={state.control}
            frame={frameOf(state)}
            onInput={(events) => probe(`input:${state.id}:${events.map((event) => (event.type === "key" ? `key-${event.action}-${event.key}` : event.type === "pointer" ? `pointer-${event.action}` : event.type)).join(",")}`)()}
            onRequestClipboard={(id) => probe(`clipboard:${state.id}:${id}`)()}
            onRelease={probe(`release:${state.id}`)}
            onRetry={probe(`retry:${state.id}`)}
          />
        </View>
      ))}
    </View>
  );
}
