import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { I18nProvider } from "@/lib/i18n";

import { DIALOG_FRAME, dialogStates, dialogTestIds as ids } from "../../../src/ui/dialog/dialog.states";
import type { DialogState } from "../../../src/ui/dialog/dialog.states";

function DialogFrame({ state }: { state: DialogState }) {
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  return (
    <div ref={setFrame} style={{ position: "relative", transform: "translateZ(0)", overflow: "hidden", ...DIALOG_FRAME }}>
      {frame ? (
        <I18nProvider>
          <OverlayContainerContext.Provider value={frame}>
            <Dialog open>
              <div style={{ padding: 16 }}>
                <DialogTrigger asChild>
                  <Button data-testid={ids.trigger} variant="outline">
                    {state.trigger}
                  </Button>
                </DialogTrigger>
              </div>
              <DialogContent
                data-testid={ids.popup}
                fullWindow={state.fullWindow}
                showCloseButton={state.showCloseButton}
                backdropProps={{ "data-testid": ids.backdrop } as Record<string, string>}
              >
                <DialogHeader data-testid={ids.header}>
                  <DialogTitle data-testid={ids.title}>{state.title}</DialogTitle>
                  <DialogDescription data-testid={ids.description}>{state.description}</DialogDescription>
                </DialogHeader>
                <Input data-testid={ids.field} aria-label={state.field.label} placeholder={state.field.placeholder} />
                <DialogFooter data-testid={ids.footer}>
                  <Button data-testid={ids.cancel} variant="outline">{state.cancel}</Button>
                  <Button data-testid={ids.confirm}>{state.confirm}</Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </OverlayContainerContext.Provider>
        </I18nProvider>
      ) : null}
    </div>
  );
}

export function DialogFixture() {
  return <DialogFrame state={dialogStates.dialog} />;
}

export function DialogFullFixture() {
  return <DialogFrame state={dialogStates["dialog-full"]} />;
}
