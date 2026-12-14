import { host, platform, signal, View } from "nsh";

import { useGuestsStore } from "@/lib/guests/store";
import { guestHasSharedSurface, guestSurfaceDocking } from "@/lib/guests/surfaces";
import { useUIStore } from "@/stores/useUIStore";

import { showLocale } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { ContextSurfacePanes } from "../../src/ui/context-surface-panes";
import { GUEST, panelState, ROOT, SIMPLE_GUEST, SURFACE_GUEST, surfacePlacement, surfaceState, UNIT } from "../../src/ui/context-surface-panes.states";
import { probe } from "../probe";

const guests = [GUEST, SIMPLE_GUEST, SURFACE_GUEST];
const guestSurfaces = new Map(guests.map((guest) => [guest.id, { sharedSurface: guestHasSharedSurface(guest), docking: guestSurfaceDocking(guest) ?? undefined }]));

export function ContextSurfacePanesFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const state = surfaceState(String(host.params.unit ?? ""));
  const ready = signal(!state.locale);
  if (state.locale) void showLocale(state.locale).then(() => ready.set(true));
  useUIStore.setState({
    contextPanelByDirectory: { [ROOT]: panelState(state) }, contextSurfaceZones: surfacePlacement(state),
    contextEditorTreeVisible: state.treeVisible === true, contextEditorVisible: state.editorVisible !== false, fileTreeSide: state.treeSide ?? "right",
  });
  useGuestsStore.setState({ guests, status: "ready" });
  const visitedBrowser = signal(new Set([state.activeTab ?? state.tabs[0]?.id]));
  const activeTab = signal(state.activeTab ?? state.tabs[0]?.id);
  const showTab = (tabId: string | undefined) => {
    if (!tabId) return;
    activeTab.set(tabId);
    if (state.lifecycle === "browser") visitedBrowser.set(new Set([...visitedBrowser(), tabId]));
    useUIStore.setState({ contextPanelByDirectory: { [ROOT]: panelState(state, tabId) } });
  };
  const loaded = () => state.tabs.filter((tab) => tab.mode === "browser" && visitedBrowser().has(tab.id)).map((tab) => ({
    id: tab.id, directory: ROOT, targetPath: tab.targetPath, ownerSessionId: tab.ownerSessionId, usesUserLogins: tab.usesUserLogins === true,
  }));
  const terminalScopes = new Set<string | null>();
  return () => ready() ? (
    <View testID="fixture" class="bg-background" style={{ width: state.width ?? 520, height: 400, direction: state.locale === "ar" ? "rtl" : "ltr" }}>
      {state.lifecycle ? (
        <View class="flex-row gap-2">
          <Button size="sm" label="First tab" testID={`${UNIT}-first`} variant={activeTab() === state.tabs[0]?.id ? "default" : "outline"} onPress={() => showTab(state.tabs[0]?.id)} />
          <Button size="sm" label="Second tab" testID={`${UNIT}-second`} variant={activeTab() === state.tabs[1]?.id ? "default" : "outline"} onPress={() => showTab(state.tabs[1]?.id)} />
        </View>
      ) : null}
      <View testID={`${UNIT}-zone`} class="relative min-h-0 flex-1">
        <ContextSurfacePanes testID={UNIT} effectiveDirectory={ROOT} draftSpace={state.draft} folderGone={state.folderGone} chatCovered={state.covered}
          loadedBrowserTabs={loaded()} guestSurfaces={guestSurfaces}
          tree={{
            panelDirectory: ROOT, listingOf: ({ directory }: { directory: string }) => ({
              childrenByDir: { [directory]: [] }, loadErrorsByDir: {}, refreshRoot: async () => undefined, refreshDirectory: async () => undefined,
            }),
          }}
          terminal={(tab) => {
            if (!terminalScopes.has(tab.targetDirectory)) { terminalScopes.add(tab.targetDirectory); probe(`terminal:${tab.targetDirectory}`)(); }
            return {};
          }}
          onViewChat={(directory, session) => probe(`chat:${directory}:${session}`)()}
          onShownBrowserTab={(directory, tabId) => probe(`browser:${directory}:${tabId}`)()}
          sameEditorUpstream={() => true}
          selectEditorFile={(directory, file, options) => probe(`file:${directory}:${file}:${options.allowOutsideRoot}`)()}
          receivedPage={() => ({
            receivedPage: { page: null, error: null, missing: false, turnedOff: false, reload: () => new Promise<void>(() => undefined), accept: () => undefined, fail: () => undefined },
          })}
        />
      </View>
    </View>
  ) : null;
}
