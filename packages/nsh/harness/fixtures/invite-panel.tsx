import { signal, View } from "nsh";

import { InvitePanel } from "../../src/ui/invite-panel";
import { INVITE_EXPIRES_AT, INVITE_LINK, invitePanelStates } from "../../src/ui/invite-panel.states";
import type { InvitePanelState } from "../../src/ui/invite-panel.states";
import { probe } from "../probe";
import qr from "./invite-panel-qr.png";

function InviteFrame({ state }: { state: InvitePanelState }) {
  const open = signal(state.open);
  const invitation = { link: state.withoutLink ? "" : INVITE_LINK, expiresAt: INVITE_EXPIRES_AT };
  return (
    <View testID={`${state.id}-frame`} class="items-start" style={{ width: state.width, direction: state.direction }}>
      <InvitePanel
        testID={state.id}
        invitation={open() ? invitation : null}
        busy={state.busy}
        qrDataUrl={open() && invitation.link ? qr.url : null}
        onOpen={() => { probe(`${state.id}:open`)(); open.set(true); }}
        onClose={() => { probe(`${state.id}:close`)(); open.set(false); }}
      />
    </View>
  );
}

export function InvitePanelFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {invitePanelStates.map((state) => <InviteFrame state={state} />)}
    </View>
  );
}
