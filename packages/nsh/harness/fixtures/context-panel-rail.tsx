import { host, signal, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { ContextPanelRail } from "../../src/ui/context-panel-rail";
import { RAIL_DIRECTORY, RAIL_FRAME } from "../../src/ui/context-panel-rail.states";
import { probe } from "../probe";

export function ContextPanelRailFixture() {
  const changedFiles = signal(0);
  return (
    <View testID="fixture" class="self-start bg-background text-foreground" style={RAIL_FRAME}>
      <ContextPanelRail
        testID="rail"
        directoryKey={RAIL_DIRECTORY}
        changedFilesCount={changedFiles()}
        contextUsage={host.params.contextUsage === "true"
          ? { contextReading: { sessionId: "ses-1", fill: { state: "measured", totalTokens: 28_600 }, limit: 200_000 }, totalCost: 0.42 }
          : undefined}
        onOpenSurface={(_directory, mode) => probe(`rail:open:${mode}`)()}
        onClearGuestBadge={(plugin) => probe(`rail:clear:${plugin}`)()}
      />
      {host.params.changeGitCount === "true" ? (
        <View class="absolute start-12 top-0 w-32">
          <Button testID="change-git-count" label="Change Git count" onPress={() => changedFiles.set(changedFiles() === 0 ? 3 : 0)} />
        </View>
      ) : null}
      {host.params.switchLocale === "true" ? (
        <View class="absolute start-12 top-0 w-24">
          <Button testID="switch-locale" label="Arabic" onPress={() => void showLocale("ar")} />
        </View>
      ) : null}
    </View>
  );
}
