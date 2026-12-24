import { mount, signal, Text, View } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { useUnifiedGitPanel } from "../../../../../src/ported/components/views/git/useUnifiedGitPanel";
import type { GitPanelZoneLayout } from "../../../../../src/ported/components/views/git/useUnifiedGitPanel";
import { select } from "../../../../../src/state/bind";
import { useHook } from "../../../../../src/state/hooks/use-hook";
import { Button } from "../../../../../src/ui/button";

function Panel() {
  const zoneLayout = signal<GitPanelZoneLayout>({ axis: "width", targetSize: 1_214, animating: false });
  const active = signal(true);
  const mobile = signal(false);
  const externalScope = signal<"staged" | null>(null);
  const lastChange = signal("none");
  const remembered = select(useUIStore, (state) => state.lastGitPanelScope);
  const panel = useHook(() => useUnifiedGitPanel({
    isActive: active(),
    isMobile: mobile(),
    diffScope: externalScope(),
    targetFilePath: null,
    onDiffScopeChange: (scope) => lastChange.set(scope),
    zoneLayout: zoneLayout(),
  }));
  const reportWidth = (width: number) => panel().onLayout({ bounds: { origin: { x: 0, y: 0 }, size: { width, height: 20 } } });
  return (
    <View>
      <View
        style={{ width: 1_200, height: 20 }}
        ref={(node) => panel().setRootRef(node)}
        onLayout={(event) => panel().onLayout(event)}
      />
      <Text>{panel().isWide ? "wide" : "narrow"}</Text>
      <Text>{`pin:${panel().pinnedWidth ?? "none"}`}</Text>
      <Text>{`scope:${panel().activeScope}`}</Text>
      <Text>{`remembered:${remembered()}`}</Text>
      <Text>{`change:${lastChange()}`}</Text>
      <Text>{`focus:${panel().focusRequest?.path ?? "none"}:${panel().focusRequest?.staged ?? false}`}</Text>
      <Button testID="narrow-animation" label="Narrow animation" onPress={() => zoneLayout.set({ axis: "width", targetSize: 494, animating: true })} />
      <Button testID="mid-animation" label="Intermediate width" onPress={() => reportWidth(900)} />
      <Button testID="settle" label="Settle" onPress={() => zoneLayout.set({ ...zoneLayout(), animating: false })} />
      <Button testID="measure-wide" label="Measure wide" onPress={() => {
        zoneLayout.set({ axis: "width", targetSize: 864, animating: false });
        reportWidth(850);
      }} />
      <Button testID="height-animation" label="Height animation" onPress={() => zoneLayout.set({ axis: "height", targetSize: 300, animating: true })} />
      <Button testID="mobile" label="Mobile" onPress={() => mobile.set(true)} />
      <Button testID="choose-branch" label="Branch" onPress={() => panel().handleScopeChange("branch")} />
      <Button testID="show-turn" label="Show turn" onPress={() => panel().handleScopeChange("turn", { remember: false })} />
      <Button testID="choose-commit" label="Commit" onPress={() => panel().handleScopeChange("commit")} />
      <Button testID="pending-file" label="Pending file" onPress={() => useUIStore.setState({ pendingDiffFile: "src/index.ts", pendingDiffScope: null })} />
      <Button testID="pending-staged" label="Pending staged file" onPress={() => useUIStore.setState({ pendingDiffFile: "src/staged.ts", pendingDiffScope: "staged" })} />
      <Button testID="deactivate" label="Deactivate" onPress={() => active.set(false)} />
      <Button testID="external-stage" label="External staged scope" onPress={() => externalScope.set("staged")} />
    </View>
  );
}

function Fixture() {
  useUIStore.setState({ lastGitPanelScope: "working", pendingDiffFile: null, pendingDiffScope: null, pendingDiffStaged: false, pendingTurnDiffFile: null });
  const shown = signal(true);
  return (
    <View>
      <Button testID="toggle-panel" label="Toggle panel" onPress={() => shown.set(!shown())} />
      {shown() ? <Panel /> : null}
    </View>
  );
}

mount(Fixture);
