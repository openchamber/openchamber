import { useState } from "react";

import { BrowserPane } from "@/components/browser/BrowserPane";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIProvider } from "@/contexts/RuntimeAPIProvider";

import { createWebAPIs } from "../../../../web/src/api";
import { BROWSER_PANE_DIRECTORY, BROWSER_PANE_FRAME, BROWSER_PANE_ID, BROWSER_PANE_TAB } from "../../../src/ui/browser-pane.states";
import { LogoProviders } from "./openchamber-logo";

function chromiumHost() {
  Object.assign(window, { __OPENCHAMBER_ELECTRON__: { runtime: "electron" } });
  return createWebAPIs();
}

export function BrowserPaneFixture() {
  const [apis] = useState(chromiumHost);
  return (
    <LogoProviders>
      <RuntimeAPIProvider apis={apis}>
        <TooltipProvider>
          <div data-testid={`${BROWSER_PANE_ID}-frame`} style={{ position: "relative", ...BROWSER_PANE_FRAME }}>
            <div data-testid={BROWSER_PANE_ID} style={{ display: "contents" }}>
              <BrowserPane
                initialUrl=""
                directory={BROWSER_PANE_DIRECTORY}
                siteDirectory={BROWSER_PANE_DIRECTORY}
                tabID={BROWSER_PANE_TAB}
                ownerSessionId={null}
                visible
              />
            </div>
          </div>
        </TooltipProvider>
      </RuntimeAPIProvider>
    </LogoProviders>
  );
}
