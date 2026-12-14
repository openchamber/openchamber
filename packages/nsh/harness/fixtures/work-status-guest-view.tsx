import { View } from "nsh";
import type { GuestStatusActionEvent } from "@openchamber/sdk";

import { Toaster } from "../../src/ui/sonner";
import { GuestStatusViewBody } from "../../src/ui/work-status-guest-view";
import type { GuestStatusActionResult } from "../../src/ui/work-status-guest-view";
import { workStatusGuestViewStates } from "../../src/ui/work-status-guest-view.states";
import { probe } from "../probe";

export const GUEST_VIEW_REFUSED = "Reset refused by the service";

const post = (id: string) => (event: GuestStatusActionEvent): Promise<GuestStatusActionResult> => {
  probe(`${id}:post:${event.id}${event.value === undefined ? "" : `=${event.value}`}`)();
  return Promise.resolve(event.id === "reset-db" ? { ok: false, message: GUEST_VIEW_REFUSED } : { ok: true });
};

const refresh = (id: string) => () => {
  probe(`${id}:refresh`)();
  return Promise.resolve();
};

export function GuestStatusViewBodyFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {workStatusGuestViewStates.map(({ id, width, direction, touch, view, failure, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <GuestStatusViewBody
            testID={id}
            {...props}
            view={view}
            failure={failure}
            touch={touch}
            postAction={post(id)}
            refresh={refresh(id)}
            openUrl={(url) => probe(`${id}:open:${url}`)()}
            onStatusControls={(binding) => probe(`${id}:controls:${binding ? binding.controls.map((control) => `${control.id}${control.disabled ? "!" : ""}`).join(",") : "null"}`)()}
            onSummary={(summary) => probe(`${id}:summary:${summary ?? ""}`)()}
          />
        </View>
      ))}
      <Toaster />
    </View>
  );
}
