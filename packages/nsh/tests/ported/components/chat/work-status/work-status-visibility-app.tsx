import { host, mount, signal, Storage, Text, View } from "nsh";

import { CLOSED_ZONE_VIEW } from "@/lib/workspace/zones";
import type { ContextPanelDirectoryState, ContextPanelTab } from "@/stores/ui/types";
import { useUIStore } from "@/stores/useUIStore";

import { useWorkStatusVisibility, WORK_STATUS_REQUIRED_ROW_WIDTH } from "../../../../../src/ported/components/chat/work-status/useWorkStatusVisibility";
import { useHook } from "../../../../../src/state/hooks/use-hook";

const tab: ContextPanelTab = {
  id: "tab-1",
  mode: host.params.file === "true" ? "file" : "git",
  targetPath: null,
  targetDirectory: null,
  dedupeKey: "fixture",
  label: null,
  sessionTitleFallback: null,
  readOnly: false,
  stagedDiff: false,
  diffScope: null,
  preview: false,
  ownerSessionId: null,
  touchedAt: 0,
};

function Button(props: { id: string; onPress: () => void }) {
  return <View testID={props.id} role="button" accessibilityLabel={props.id} onPress={props.onPress}><Text>{props.id}</Text></View>;
}

function App() {
  const params = host.params;
  const directory = "/repo";
  const isLeft = params.left === "true";
  const state: ContextPanelDirectoryState = {
    isOpen: !isLeft && params.right === "true",
    expanded: params.expanded === "true",
    tabs: params.emptyTab === "true" ? [] : [tab],
    activeTabId: isLeft || params.emptyTab === "true" ? null : tab.id,
    zones: {
      bottom: CLOSED_ZONE_VIEW,
      left: { isOpen: isLeft, expanded: false, activeTabId: isLeft ? tab.id : null },
    },
    touchedAt: 0,
  };
  useUIStore.setState({
    contextPanelByDirectory: { [directory]: state },
    contextSurfaceZones: isLeft ? { git: "left" } : {},
    contextZoneSizes: params.panelWidth ? { right: Number(params.panelWidth) } : {},
    contextEditorVisible: true,
    contextEditorTreeVisible: true,
    contextEditorTreeWidth: 240,
    workStatusPanelEnabled: params.disabled !== "true",
    isSidebarOpen: false,
  });

  const area = signal(Number(params.area ?? WORK_STATUS_REQUIRED_ROW_WIDTH));
  const attached = signal(params.late !== "true");
  let remaining = 0;
  let renders = 0;
  const pendingSidebarWidth = () => remaining;
  const measuresChatArea = params.measureArea === "true";
  const result = useHook(() => {
    void Storage.setItem("renders", String(++renders));
    return useWorkStatusVisibility({
      effectiveDirectory: params.otherDirectory === "true" ? "/other" : directory,
      isMobile: params.mobile === "true",
      isVSCode: params.vscode === "true",
      pendingSidebarWidth,
      measuresChatArea,
    });
  });

  return (
    <View class="items-start">
      <View style={{ width: area() }} onLayout={(event) => result().onAreaLayout(event)}>
        {attached() ? <View testID="row" class="h-5" style={{ width: measuresChatArea ? 1 : area() }}
          ref={result().rowRef} onLayout={(event) => result().onRowLayout(event)} /> : null}
      </View>
      <Text testID="result">{`${result().visible}:${result().fits}:${result().roomy}:${result().roomyBesidePanel}`}</Text>
      <Button id="attach" onPress={() => attached.set(true)} />
      <Button id="shrink" onPress={() => area.set(WORK_STATUS_REQUIRED_ROW_WIDTH - 1)} />
      <Button id="grow" onPress={() => area.set(WORK_STATUS_REQUIRED_ROW_WIDTH + 30)} />
      <Button id="grow-one" onPress={() => area.set(area() + 1)} />
      <Button id="resize-panel" onPress={() => useUIStore.setState({ contextZoneSizes: { right: 500 } })} />
      <Button id="sidebar-open" onPress={() => { remaining = -280; useUIStore.setState({ isSidebarOpen: true }); }} />
      <Button id="sidebar-half" onPress={() => { remaining = -140; area.set(area() - 140); }} />
      <Button id="sidebar-done" onPress={() => { remaining = 0; area.set(area() - 140); }} />
      <Button id="close-right" onPress={() => useUIStore.setState({ contextPanelByDirectory: { [directory]: { ...state, isOpen: false } } })} />
    </View>
  );
}

mount(App);
