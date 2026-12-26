import "../../src/host/install";
import { installScreenProviders } from "./screen-providers";

import { mount, signal, Text, View } from "nsh";

import { openDeepLinkUrl } from "@/apps/deepLinkNavigation";
import { openMobileWorkspaceAfterLeave } from "@/lib/mobileWorkspaceTabs";
import { useGuestDialogStore } from "@/lib/guests/dialog-store";
import { setGuestPageDirty } from "@/lib/guests/page-dirty";
import { setGuestScopePaths } from "@/lib/guests/folders";
import { useGuestsStore } from "@/lib/guests/store";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { delay } from "@/lib/timing/delay";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { MobileShellView } from "../../src/app/mobile-shell/MobileShellView";
import type { SidebarNative } from "../../src/app/sidebar/native-source";
import { bridgePackagesUi } from "../../src/state/app-bridges";
import { Button } from "../../src/ui/button";
import { ToolOutputDialog } from "../../src/ui/tool-output-dialog";

Object.assign(window, { __OPENCHAMBER_SURFACE__: "mobile" });
installScreenProviders("/work/alpha");
setGuestScopePaths(["/work/alpha"]);

type Guest = ReturnType<typeof useGuestsStore.getState>["guests"][number];
const guest = (id: string, name: string, extra: Partial<Guest>): Guest => ({
  id, name, icon: "apps", version: "1.0.0", pageEntry: "page.html", source: "path", storageId: id,
  capabilities: { requested: [], granted: [] }, ...extra,
});
useGuestsStore.setState({ status: "ready", runtimeKey: getRuntimeKey(), guests: [
  guest("sheet", "Sheet", { pageTitle: "Budget sheet", pageMobile: true }),
  guest("charts", "Charts", { pageMobile: true }),
  guest("wide", "Desktop only", {}),
  guest("waiting", "Not approved", { pageMobile: true, capabilities: { requested: ["sessions"], granted: [] } }),
] });

function App() {
  bridgePackagesUi();
  const outcome = signal("none");
  const preview = signal(false);
  const native: SidebarNative = {
    connection: () => "fixture",
    sessions: () => ({ entries: [] }), git: () => ({ entries: [] }), archived: () => ({ entries: [] }),
    opencodeProjects: () => ({ loaded: false, items: [] }),
    selectedDirectory: () => null,
    loadPreview: async () => undefined,
    loadSessions: async () => [],
    loadGit: async () => undefined,
    loadChildren: async () => undefined,
    checkFolders: async () => undefined,
    loadOpencodeProjects: async () => undefined,
  };
  useSessionUIStore.setState({ currentSessionId: "a1" });
  return (
    <View class="h-[700px] w-[390px]">
      <Text>{`asked:${outcome()}`}</Text>
      <MobileShellView testID="ms" native={native} sessionId="a1" directory="/work/alpha" onSelectSession={() => undefined}
        center={() => <View>
          <Button testID="open-page" label="open-page" onPress={() => useUIStore.getState().setOpenGuestPage("sheet")} />
          <Button testID="edit-soon" label="edit-soon" onPress={() => {
            useUIStore.getState().setOpenGuestPage("sheet");
            setGuestPageDirty(Symbol("page"), { guestId: "sheet", runtimeKey: getRuntimeKey(), dirty: true, reason: "Row 4 is not saved" });
          }} />
          <Button testID="ask-files" label="ask-files" onPress={() => {
            useUIStore.getState().setOpenGuestPage("sheet");
            setGuestPageDirty(Symbol("page"), { guestId: "sheet", runtimeKey: getRuntimeKey(), dirty: true });
            void openMobileWorkspaceAfterLeave({ tab: "files" })?.then((opened) => outcome.set(String(opened)));
          }} />
          <Button testID="ask-pages" label="ask-pages" onPress={() => {
            useUIStore.getState().setOpenGuestPage("sheet");
            setGuestPageDirty(Symbol("page"), { guestId: "sheet", runtimeKey: getRuntimeKey(), dirty: true });
            openDeepLinkUrl("openchamber://pages");
          }} />
          <Button testID="ask-extension" label="ask-extension" onPress={() => {
            useGuestDialogStore.getState().open("sheet", { kind: "session", action: "ask", sessionId: "a1", sessionTitle: "Chat", directory: "/work/alpha" });
          }} />
          <Button testID="ask-extension-then-pages" label="ask-extension-then-pages" onPress={() => {
            useGuestDialogStore.getState().open("sheet", { kind: "session", action: "ask", sessionId: "a1", sessionTitle: "Chat", directory: "/work/alpha" });
            void delay(1000).then(() => openDeepLinkUrl("openchamber://pages"));
          }} />
          <Button testID="preview-then-pages" label="preview-then-pages" onPress={() => {
            preview.set(true);
            void delay(1000).then(() => openDeepLinkUrl("openchamber://pages"));
          }} />
          <ToolOutputDialog testID="preview" isMobile popup={{ open: preview(), title: "Build output", content: "done" }} onOpenChange={preview.set} />
          <Button testID="remove-soon" label="remove-soon" onPress={() => {
            useUIStore.getState().setOpenGuestPage("sheet");
            void delay(1000).then(() => useGuestsStore.setState({ guests: [] }));
          }} />
        </View>} />
    </View>
  );
}

mount(App);
