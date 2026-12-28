import "../../src/host/install";

import { mount, Text, View } from "nsh";

import { isZoneShown } from "@/lib/workspace/zones";
import { normalizeContextPanelDirectoryKey, useUIStore } from "@/stores/useUIStore";

import { closeUnavailableBrowserTabs } from "../../src/app/shell/unavailable-browser-tabs";
import { track } from "../../src/state/bind";
import { Button } from "../../src/ui/button";

const DIRECTORY = "/work/alpha";
const key = normalizeContextPanelDirectoryKey(DIRECTORY);

useUIStore.getState().openContextPanelTab(DIRECTORY, { mode: "browser" });

mount(() => {
  closeUnavailableBrowserTabs(() => key);
  const modes = () => (track(useUIStore).contextPanelByDirectory[key]?.tabs ?? []).map((tab) => tab.mode).join(",");
  const open = () => {
    const state = track(useUIStore);
    return isZoneShown(state.contextPanelByDirectory[key], state.contextSurfaceZones, "right");
  };
  return (
    <View>
      <Text>{open() ? "panel open" : "panel closed"}</Text>
      <Text>{`tabs: ${modes()}`}</Text>
      <Button testID="notes" label="Notes" onPress={() => useUIStore.getState().openContextPanelTab(DIRECTORY, { mode: "notes" })} />
    </View>
  );
});
