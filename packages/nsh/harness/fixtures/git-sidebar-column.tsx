import { host, platform, Text, View } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { showLocale, t } from "../../src/lib/i18n";
import { GitSidebarColumn } from "../../src/ui/git-sidebar-column";
import {
  gitSidebarColumnFixtureLocale,
  gitSidebarColumnFrameHeight,
  gitSidebarColumnSavedWidth,
  gitSidebarColumnStates,
} from "../../src/ui/git-sidebar-column.states";
import { probe } from "../probe";

export function GitSidebarColumnFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  void showLocale(gitSidebarColumnFixtureLocale);
  const { setGitSidebarWidth } = useUIStore.getState();
  useUIStore.setState({
    gitSidebarWidth: gitSidebarColumnSavedWidth,
    setGitSidebarWidth: (width) => {
      probe("git-sidebar-width-change")();
      probe(`git-sidebar-width:${width}`)();
      setGitSidebarWidth(width);
    },
  });

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {gitSidebarColumnStates.map((state) => (
        <View
          testID={`${state.id}-frame`}
          class="flex-row bg-surface-muted"
          style={{ width: state.width, height: gitSidebarColumnFrameHeight, direction: state.direction }}
        >
          <GitSidebarColumn testID={state.id} containerWidth={state.width} className="bg-background">
            {"empty" in state ? null : (
              <View class="p-3">
                <Text testID={`${state.id}-content`} class="self-start text-[13.5px] leading-[20px] antialiased">
                  {"file" in state ? state.file : t("gitView.changes.changedFilesAria")}
                </Text>
              </View>
            )}
          </GitSidebarColumn>
          <View testID={`${state.id}-diff`} class="min-w-[360px] flex-1" />
        </View>
      ))}
    </View>
  );
}
