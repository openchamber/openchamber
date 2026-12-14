import { signal, Text, View } from "nsh";

import { Icon } from "../../src/ui/icon";
import { SettingsPageLayout } from "../../src/ui/settings-page-layout";
import type { SettingsSaveState } from "../../src/ui/settings-page-layout";
import { settingsPageLayoutMobileStates, settingsPageLayoutStates } from "../../src/ui/settings-page-layout.states";
import type { SettingsPageLayoutState } from "../../src/ui/settings-page-layout.states";

function StateFrame(props: { state: SettingsPageLayoutState; isMobile: boolean; saveState: () => SettingsSaveState }) {
  const { id, width, height, direction, body, titleLeading, titleAccessory, headerEnd, elementTitle, elementDescription, scrollbarTopClearance } = props.state;
  return (
    <View testID={`${id}-frame`} style={{ width, height, direction }}>
      <SettingsPageLayout
        testID={id}
        {...props.state.props}
        isMobile={props.isMobile}
        settingsSaveState={props.saveState()}
        scrollbarTopClearance={scrollbarTopClearance}
        title={elementTitle ? (
          <Text testID={`${id}-custom-title`} role="header" class="text-[15px] leading-[20px] font-semibold text-foreground">Custom heading</Text>
        ) : props.state.props.title}
        description={elementDescription ? (
          <Text testID={`${id}-custom-description`} class="text-[12px] leading-[16px] text-muted-foreground">Custom description</Text>
        ) : props.state.props.description}
        titleLeading={titleLeading ? <Icon testID={`${id}-leading`} name="palette" class="size-4" /> : undefined}
        titleAccessory={titleAccessory ? <Text testID={`${id}-accessory`} class="text-[12px] leading-[16px] text-muted-foreground">{titleAccessory}</Text> : undefined}
        headerEnd={headerEnd ? <Text testID={`${id}-action`} class="text-[12.5px] leading-[18px] text-foreground">{headerEnd}</Text> : undefined}
      >
        <Text testID={`${id}-body`} class="text-[14px] leading-[20px] text-foreground">{body}</Text>
      </SettingsPageLayout>
    </View>
  );
}

function Control(props: { testID: string; label: string; onPress: () => void }) {
  return (
    <View testID={props.testID} role="button" onPress={props.onPress}>
      <Text class="text-[12px] leading-[16px] text-foreground">{props.label}</Text>
    </View>
  );
}

export function SettingsPageLayoutFixture() {
  const saveState = signal<SettingsSaveState>("error");
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      <View class="flex-row gap-3">
        <Control testID="settings-page-layout-report-saving" label="Saving" onPress={() => saveState.set("saving")} />
        <Control testID="settings-page-layout-report-saved" label="Saved" onPress={() => saveState.set("idle")} />
        <Control testID="settings-page-layout-report-error" label="Error" onPress={() => saveState.set("error")} />
      </View>
      {settingsPageLayoutStates.map((state) => (
        <StateFrame state={state} isMobile={false} saveState={saveState} />
      ))}
    </View>
  );
}

export function SettingsPageLayoutMobileFixture() {
  const saveState = signal<SettingsSaveState>("idle");
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {settingsPageLayoutMobileStates.map((state) => (
        <StateFrame state={state} isMobile saveState={saveState} />
      ))}
    </View>
  );
}
