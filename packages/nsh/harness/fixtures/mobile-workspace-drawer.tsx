import { signal, Text, View } from "nsh";

import type { MobileWorkspaceTab } from "@/lib/mobileWorkspaceTabs";

import { Button } from "../../src/ui/button";
import { MobileWorkspaceDrawer } from "../../src/ui/mobile-workspace-drawer";
import { mobileWorkspaceStates, workspaceDirectory, workspaceDrawer, workspaceInitialCommit, workspaceInitialDiff, workspaceSingleTab, workspaceTab } from "../../src/ui/mobile-workspace-drawer.states";
import type { MobileWorkspaceState } from "../../src/ui/mobile-workspace-drawer.states";
import { probe } from "../probe";
import { bridgeUnitContexts } from "../unit-bridges";

export function MobileWorkspaceDrawerFixture() {
  bridgeUnitContexts(workspaceDirectory);
  const state = signal<MobileWorkspaceState>("panel");
  const tab = signal<MobileWorkspaceTab>("status");
  const order = signal<MobileWorkspaceTab[]>([]);
  const open = signal(true);
  const select = (next: MobileWorkspaceState) => {
    state.set(next);
    tab.set(workspaceTab(next));
    open.set(next !== "closed");
  };
  return (
    <View testID="fixture" class="self-start gap-2 bg-background p-4">
      <View class="flex-row flex-wrap gap-1">
        {mobileWorkspaceStates.map((item) => <Button testID={`workspace-state-${item}`} variant="ghost" size="xs" onPress={() => select(item)}><Text>{item}</Text></Button>)}
      </View>
      <View testID="workspace-frame" style={{ width: state() === "rtl" ? 300 : 390, height: 580 }}>
        <MobileWorkspaceDrawer open={open()} closing={state() === "closing"} onClose={() => { probe("close")(); open.set(false); }}
          tab={tab()} onTabChange={(value) => { probe(`tab:${value}`)(); tab.set(value); }}
          variant={workspaceDrawer(state()) ? "drawer" : "panel"} direction={state() === "rtl" ? "rtl" : "ltr"} covered={state() === "covered"}
          tabOrder={order()} setTabOrder={(value) => { order.set(value); probe(`order:${value.join(",")}`)(); }}
          hiddenTabs={state() === "single" ? workspaceSingleTab : []}
          waitingPagesCount={state() === "pages" ? 2 : 0} receivedPagesShown={state() === "pages"}
          workflowsShown={state() === "workflows" || state() === "covered"} directory={workspaceDirectory} guestCatalogUnavailable={state() === "guest-error"}
          pendingChangesDiff={state() === "changes" ? workspaceInitialDiff : null}
          pendingChangesCommit={state() === "commit" ? workspaceInitialCommit : null}
          browserProps={{ previewIsolation: true, testID: "mobile-browser" }}
          registerPreviewBackHandler={(handler) => probe(handler ? "preview-back-bound" : "preview-back-cleared")()}
          onOpenPlan={({ id }) => probe(`plan:${id}`)()}
          onOpenReceivedPage={({ receivedId }) => probe(`page:${receivedId}`)()}
        />
      </View>
    </View>
  );
}
