import { host, mount, Storage, Text, View } from "nsh";

import "../../src/host/install";

import { normalizeContextPanelDirectoryKey, useUIStore } from "@/stores/useUIStore";

import { BrowserPanel } from "../../src/app/browser";
import { BROWSER_APP_DIRECTORY, BROWSER_APP_FIRST_URL, BROWSER_APP_SECOND_URL, BROWSER_APP_TABS_KEY } from "./browser-keys";

// The UI store React's context panel keeps its tabs in, seeded through its own actions.
const ui = useUIStore.getState();
const key = normalizeContextPanelDirectoryKey(BROWSER_APP_DIRECTORY);
useUIStore.setState({ contextPanelByDirectory: {}, contextSurfaceZones: {} });

const scenario = host.params.scenario ?? "active";
if (scenario === "none") {
  ui.openContextSurface(key, "git");
} else {
  ui.openContextPanelTab(key, { mode: "browser", targetPath: BROWSER_APP_FIRST_URL, dedupeKey: "browser:first" });
  ui.openContextPanelTab(key, { mode: "browser", targetPath: BROWSER_APP_SECOND_URL, dedupeKey: "browser:second" });
}
const tabs = useUIStore.getState().contextPanelByDirectory[key]?.tabs.filter((tab) => tab.mode === "browser").map((tab) => tab.id) ?? [];
void Storage.setItem(BROWSER_APP_TABS_KEY, JSON.stringify(tabs));

const tabId = scenario === "first" ? tabs[0] : undefined;

mount(() => (
  <View class="h-[700px] w-[900px] flex-col bg-background">
    <View testID="select-first" role="button" onPress={() => { if (tabs[0]) ui.setActiveContextPanelTab(key, tabs[0]); }}>
      <Text>Select first</Text>
    </View>
    <View class="relative flex-1">
      <BrowserPanel directory={BROWSER_APP_DIRECTORY} tabId={tabId} testID="browser" />
    </View>
  </View>
));
