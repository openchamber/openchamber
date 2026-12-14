import { useLayoutEffect } from "react";

import { ConnectComputerDialog } from "@/components/sections/remote-instances/ConnectComputerDialog";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { useEnterprisePolicyStore } from "@/stores/useEnterprisePolicyStore";

import { CONNECT_COMPUTER_ID, connectComputerState, connectPairingResult } from "../../../src/ui/connect-computer-dialog.states";
import { Tagger } from "./tag";

const ID = CONNECT_COMPUTER_ID;
const state = connectComputerState(new URLSearchParams(location.search).get("state"));
useEnterprisePolicyStore.setState({ remoteMachines: state.remoteMachines });

const tag = (element: Element | null | undefined, testID: string) => {
  if (element && element.getAttribute("data-testid") !== testID) element.setAttribute("data-testid", testID);
};

const tagDialog = (root: HTMLElement) => {
  const popup = root.querySelector('[data-slot="dialog-content"]');
  if (!popup) return;
  tag(popup, ID);
  tag(popup.querySelector('[data-slot="dialog-title"]'), `${ID}-title`);
  const description = popup.querySelector('[data-slot="dialog-description"]');
  if (description && !description.classList.contains("sr-only")) tag(description, `${ID}-description`);
  tag(popup.querySelector("form"), `${ID}-form`);
  tag(popup.querySelector("#pairing-computer-name")?.closest('[data-slot="input-wrapper"], div'), `${ID}-computer-name`);
  tag(popup.querySelector("#pairing-phone-name")?.closest('[data-slot="input-wrapper"], div'), `${ID}-phone-name`);
  tag(popup.querySelector('form button[type="submit"]'), `${ID}-create`);
  tag(popup.querySelector('[role="status"]'), `${ID}-error`);
  const result = popup.querySelector("code")?.closest("div.flex-col");
  tag(result, `${ID}-result`);
  tag(popup.querySelector("code"), `${ID}-link`);
  tag(popup.querySelector("img"), `${ID}-qr`);
  const resultButtons = result ? [...result.querySelectorAll("button")] : [];
  tag(resultButtons.find((button) => button.closest(".oc-tile-inset")), `${ID}-copy`);
  tag(resultButtons.find((button) => !button.closest(".oc-tile-inset")), `${ID}-done`);
  const groups = [...popup.querySelectorAll('form [role="group"]')];
  if (state.remoteMachines) tag(groups[0], `${ID}-kind`);
  tag(groups.at(state.remoteMachines ? 1 : 0), `${ID}-transport`);
};

export function ConnectComputerDialogFixture() {
  const container = document.getElementById("fixture");
  useLayoutEffect(() => {
    if (!container) return;
    Object.assign(container.style, { display: "block", position: "fixed", inset: "0" });
    container.dir = state.direction;
    return () => container.removeAttribute("style");
  }, [container]);
  return (
    <I18nProvider>
      <TooltipProvider>
        <OverlayContainerContext.Provider value={container}>
          <Tagger apply={tagDialog} />
          <ConnectComputerDialog
            clientAuth={{ createPairingSession: async () => connectPairingResult }}
            options={state.options}
            startWithPhone={state.startWithPhone}
            onCreated={() => undefined}
            onClose={() => undefined}
          />
        </OverlayContainerContext.Provider>
      </TooltipProvider>
    </I18nProvider>
  );
}
