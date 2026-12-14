import { useState } from "react";

import { GuestAttachDialog } from "@/components/layout/GuestAttachDialog";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { GUEST_ATTACH_DIALOG_STATE_PARAM, guestAttachDialogStates } from "../../../src/ui/guest-attach-dialog.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const state = guestAttachDialogStates.find((candidate) => candidate.id === new URLSearchParams(window.location.search).get(GUEST_ATTACH_DIALOG_STATE_PARAM))
  ?? guestAttachDialogStates[0];

function tagParts(root: HTMLElement) {
  if (state) root.querySelector('[data-slot="dialog-content"]')?.setAttribute("data-testid", state.id);
}

export function GuestAttachDialogFixture() {
  const [guestId, setGuestId] = useState<string | null>(state?.guestId ?? null);
  if (!state) return null;
  return (
    <I18nProvider>
      <TooltipProvider>
        <PortalsInFixture />
        <Tagger apply={tagParts} />
        <div dir={state.direction} style={{ width: 1280, height: 800 }}>
          <GuestAttachDialog guestId={guestId} onOpenChange={(open) => { if (!open) setGuestId(null); }} />
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
