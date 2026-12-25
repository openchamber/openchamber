import "../../src/host/install";

import { mount, Text, View } from "nsh";

import { githubLikeDescriptor } from "@/lib/source-control/providers/descriptor.fixture";
import { useSourceControlProviderRegistry } from "@/lib/source-control/providers/registry";
import { getSourceControlAuthKey, useSourceControlAuthStore } from "@/stores/useSourceControlAuthStore";
import { normalizeContextPanelDirectoryKey, useUIStore } from "@/stores/useUIStore";
import { isZoneShown } from "@/lib/workspace/zones";

import { closeUnavailablePullPanel } from "../../src/app/shell/unavailable-pull-panel";
import { track } from "../../src/state/bind";
import { Button } from "../../src/ui/button";

const DIRECTORY = "/work/alpha";
const key = normalizeContextPanelDirectoryKey(DIRECTORY);
const ui = useUIStore.getState;
const github = githubLikeDescriptor();
useSourceControlProviderRegistry.setState({ status: "ready", holdsList: true, ordered: [github], byId: new Map([[github.id, github]]) });
let tab: string | null = null;

const checked = () => {
  const authKey = getSourceControlAuthKey({ provider: github.id, instance: "github.com", directory: key });
  // SAFETY: the rule reads only whether the account was checked and whether it is connected.
  useSourceControlAuthStore.setState({ entries: { [authKey]: { hasChecked: true, status: { connected: false } } } as never });
};

mount(() => {
  closeUnavailablePullPanel(() => key);
  const open = () => {
    const state = track(useUIStore);
    return isZoneShown(state.contextPanelByDirectory[key], state.contextSurfaceZones, "right");
  };
  return (
    <View>
      <Text>{open() ? "panel open" : "panel closed"}</Text>
      <Button testID="checked" label="Checked" onPress={checked} />
      <Button testID="item" label="Item" onPress={() => {
        tab = ui().openTrackerItem(DIRECTORY, { url: "https://github.com/acme/app/issues/7", key: "github.com/acme/app#7", label: "#7", targetDirectory: null });
      }} />
      <Button testID="close" label="Close" onPress={() => { if (tab) ui().closeContextPanelTab(DIRECTORY, tab); }} />
    </View>
  );
});
