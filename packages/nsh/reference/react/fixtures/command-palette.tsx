import { useLayoutEffect, useState } from "react";
import { CommandPalette } from "@/components/ui/CommandPalette";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { RuntimeAPIProvider } from "@/contexts/RuntimeAPIProvider";
import { opencodeClient } from "@/lib/opencode/client";
import { useUIStore } from "@/stores/useUIStore";
import { SyncProvider } from "@/sync/sync-context";
import { createWebAPIs } from "../../../../web/src/api";
import { LogoProviders } from "./openchamber-logo";

export function CommandPaletteFixture() {
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [apis] = useState(() => createWebAPIs());
  useLayoutEffect(() => {
    const store = useUIStore.getState();
    const previous = store.isCommandPaletteOpen;
    store.setCommandPaletteOpen(true);
    return () => store.setCommandPaletteOpen(previous);
  }, []);
  return <div ref={setFrame} data-testid="command-palette-frame" style={{ width: 840, height: 640, transform: "translateZ(0)", overflow: "hidden" }}>
    {frame && <LogoProviders>
      <SyncProvider sdk={opencodeClient.getSdkClient()} directory="">
        <RuntimeAPIProvider apis={apis}>
          <OverlayContainerContext.Provider value={frame}><CommandPalette /></OverlayContainerContext.Provider>
        </RuntimeAPIProvider>
      </SyncProvider>
    </LogoProviders>}
  </div>;
}
