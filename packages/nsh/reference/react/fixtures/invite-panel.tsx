import { useState } from "react";

import { InvitePanel } from "@/components/sections/account/storage/InvitePanel";
import { I18nProvider } from "@/lib/i18n";

import { INVITE_EXPIRES_AT, INVITE_LINK, invitePanelStates } from "../../../src/ui/invite-panel.states";
import type { InvitePanelState } from "../../../src/ui/invite-panel.states";
import { Tagger } from "./tag";

const tag = (element: Element | null | undefined, testID: string) => {
  if (element && element.getAttribute("data-testid") !== testID) element.setAttribute("data-testid", testID);
};

const tagAll = (root: HTMLElement) => {
  for (const state of invitePanelStates) {
    const panel = root.querySelector<HTMLElement>(`[data-testid="${state.id}-frame"]`)?.firstElementChild;
    if (!panel) continue;
    tag(panel, state.id);
    if (panel.tagName === "BUTTON") continue;
    tag(panel.querySelector("p"), `${state.id}-description`);
    tag(panel.querySelector("img"), `${state.id}-qr`);
    tag(panel.querySelector("span.typography-micro"), `${state.id}-waiting`);
    tag(panel.querySelector(":scope > div:last-child button"), `${state.id}-cancel`);
  }
};

function InviteFrame({ state }: { state: InvitePanelState }) {
  const [open, setOpen] = useState(state.open);
  return (
    <div dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width, display: "flex", flexDirection: "column", alignItems: "flex-start" }}>
      <InvitePanel
        invitation={open ? { link: state.withoutLink ? "" : INVITE_LINK, expiresAt: INVITE_EXPIRES_AT } : null}
        busy={state.busy}
        onOpen={() => setOpen(true)}
        onClose={() => setOpen(false)}
      />
    </div>
  );
}

export function InvitePanelFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {invitePanelStates.map((state) => <InviteFrame key={state.id} state={state} />)}
        <Tagger apply={tagAll} />
      </div>
    </I18nProvider>
  );
}
