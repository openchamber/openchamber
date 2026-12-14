import { host, platform, View } from "nsh";

import { GuestToolCard } from "../../src/ui/guest-tool-card";
import { GUEST_ID, GUEST_TOOL, guestToolCardStates } from "../../src/ui/guest-tool-card.states";
import { probe } from "../probe";

export function GuestToolCardFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const states = host.params.behavior === "true" ? guestToolCardStates.filter((state) => state.withOpener) : guestToolCardStates;
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {states.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <GuestToolCard
            testID={state.id}
            result={state.result}
            guestId={GUEST_ID}
            tool={GUEST_TOOL}
            opener={state.withOpener ? { icon: { kind: "name", name: "external-link" }, open: (value) => probe(`${state.id}:open:${value}`)() } : null}
          />
        </View>
      ))}
    </View>
  );
}
