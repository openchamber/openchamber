import { useLayoutEffect, useState } from "react";

import { MachineWorkDialogs } from "@/components/machine-work/MachineWorkDialogs";
import { closeMachineWorkDialog, openMachineWorkDialog, useMachineWorkDialogs } from "@/components/machine-work/machineWorkDialogState";
import { Button } from "@/components/ui/button";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { useNodesStore } from "@/lib/locations/nodes-store";

import { machineWorkDialogIds as ids, machineWorkDialogsFrameId, machineWorkDialogsState, machineWorkDialogsStates, moveRequest, projectRequest } from "../../../src/ui/machine-work-dialogs.states";

function holdMovePlan(original: typeof fetch): typeof fetch {
  return (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, location.href);
    const method = init?.method ?? (input instanceof Request ? input.method : "GET");
    if (method !== "GET" || !/^\/api\/openchamber\/nodes\/[^/]+\/sessions\/[^/]+\/move$/.test(url.pathname)) {
      return original(input, init);
    }
    const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
    return new Promise<Response>((_, reject) => {
      if (signal?.aborted) reject(signal.reason);
      else signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
    });
  };
}

function Stage({ state }: { state: ReturnType<typeof machineWorkDialogsState> }) {
  const { t } = useI18n();
  const open = useMachineWorkDialogs((store) => store.open);
  return (
    <>
      <div
        data-testid={machineWorkDialogsFrameId(state, Boolean(open))}
        className="flex h-full w-full flex-col items-start gap-2 bg-background p-4"
        style={{ maxWidth: state.width }}
      >
        {state.launchers ? (
          <>
            <Button data-testid={ids.project} variant="outline" onClick={() => openMachineWorkDialog(projectRequest)}>
              {t("machineWork.send.title", { project: projectRequest.label })}
            </Button>
            <Button data-testid={ids.move} variant="outline" onClick={() => openMachineWorkDialog(moveRequest)}>
              {t("machineWork.move.title")}
            </Button>
          </>
        ) : null}
      </div>
      <MachineWorkDialogs />
    </>
  );
}

export function MachineWorkDialogsFixture() {
  const params = new URLSearchParams(location.search);
  const state = machineWorkDialogsState(params.get("state") ?? (location.hash.slice(1) || params.get("unit") || undefined));
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const previousOpen = useMachineWorkDialogs.getState().open;
    const previousNodes = useNodesStore.getState();
    const previousLocale = useI18nStore.getState();
    const originalFetch = window.fetch;
    window.fetch = holdMovePlan(originalFetch.bind(window));
    useNodesStore.setState({ nodes: new Map(), loaded: true });
    if (state.props.open) openMachineWorkDialog(state.props.open);
    else closeMachineWorkDialog();
    let mounted = true;
    void previousLocale.setLocale(state.locale).then((loaded) => {
      if (mounted) setReady(loaded);
    });
    return () => {
      mounted = false;
      window.fetch = originalFetch;
      useMachineWorkDialogs.setState({ open: previousOpen });
      useNodesStore.setState(previousNodes);
      void previousLocale.setLocale(previousLocale.locale);
    };
  }, [state]);

  return (
    <div ref={setFrame} dir={state.direction} className="h-dvh w-screen bg-background text-foreground">
      {ready && frame ? (
        <I18nProvider>
          <OverlayContainerContext.Provider value={frame}>
            <Stage state={state} />
          </OverlayContainerContext.Provider>
        </I18nProvider>
      ) : null}
    </div>
  );
}

export const machineWorkDialogsFixtures = machineWorkDialogsStates.map(({ id }) => [id, MachineWorkDialogsFixture] as const);
