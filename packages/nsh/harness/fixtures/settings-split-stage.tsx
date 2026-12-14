import { effect, signal, Text, View } from "nsh";

import { t } from "../../src/lib/i18n";
import { SettingsSplitStage } from "../../src/ui/settings-split-stage";
import {
  settingsSplitStageError, settingsSplitStageRows, settingsSplitStageTranslatedText,
} from "../../src/ui/settings-split-stage.states";
import type { SettingsSplitStageState } from "../../src/ui/settings-split-stage.states";
import { probe } from "../probe";

function BrokenPane(): never {
  throw new Error(settingsSplitStageError);
}

function PaneText(props: { testID?: string; text: string }) {
  return (
    <View testID={props.testID} class="px-3 py-1">
      <Text class="text-start text-[14px] leading-5">{props.text}</Text>
    </View>
  );
}

function StageButton(props: { testID: string; label: string; onPress: () => void }) {
  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={props.label}
      focusable
      class="h-10 items-center justify-center bg-muted hover:bg-interactive-hover focus-visible:bg-interactive-hover"
      onPress={props.onPress}
    >
      <Text class="text-[14px] leading-5">{props.label}</Text>
    </View>
  );
}

function SidebarItem(props: { id: string; onOpen: () => void }) {
  effect(probe("sidebar-mounted"));
  return (
    <View class="h-36">
      <StageButton testID={`${props.id}-open`} label={t("settings.page.skills.title")} onPress={props.onOpen} />
    </View>
  );
}

function StageFrame({ state }: { state: SettingsSplitStageState }) {
  const { id, width, height = 100, direction = "ltr", props } = state;
  const detail = signal(false);
  const opened = probe("open");
  const closed = probe("back");
  const sidebar = () => {
    switch (props.sidebar) {
      case "item":
        return <SidebarItem id={id} onOpen={() => { opened(); detail.set(true); }} />;
      case "error":
        return () => <BrokenPane />;
      case "translated":
        return <PaneText testID={`${id}-list`} text={settingsSplitStageTranslatedText} />;
      case "text":
        return <PaneText testID={props.showSidebar ? `${id}-list` : undefined} text={t("settings.page.agents.title")} />;
    }
  };
  const content = () => {
    if (detail()) {
      return <StageButton testID={`${id}-back`} label={t("settings.view.actions.back")} onPress={() => { closed(); detail.set(false); }} />;
    }
    switch (props.content) {
      case "error":
        return () => <BrokenPane />;
      case "long":
        return <PaneText testID={`${id}-page`} text={t("settings.skills.page.field.descriptionHint")} />;
      case "text":
        return <PaneText testID={`${id}-page`} text={t("settings.page.commands.title")} />;
      default:
        return props.content;
    }
  };
  return (
    <View testID={`${id}-frame`} style={{ width, height, direction }}>
      <SettingsSplitStage testID={id} showSidebar={props.showSidebar && !detail()} sidebar={sidebar()} content={content()} />
    </View>
  );
}

export function SettingsSplitStageFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {settingsSplitStageRows.map((row) => (
        <View class="flex-row gap-3">
          {row.map((state) => <StageFrame state={state} />)}
        </View>
      ))}
    </View>
  );
}
