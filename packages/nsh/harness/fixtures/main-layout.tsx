import { host, signal, View } from "nsh";

import { Button } from "../../src/ui/button";
import { helpProTips, helpShortcutSections } from "../../src/ui/help-dialog/help-dialog.fixture";
import { MainLayout } from "../../src/ui/main-layout";
import type { MainLayoutProps } from "../../src/ui/main-layout";
import { mainLayoutHeight, mainLayoutStates } from "../../src/ui/main-layout.states";
import type { MainLayoutState } from "../../src/ui/main-layout.states";
import { probe } from "../probe";

function Frame({ state }: { state: MainLayoutState }) {
  const surfacePages = signal(state.props.surfacePages ?? []);
  const openDialogs = signal(state.props.openDialogs ?? []);
  const guest = signal(state.props.openGuestPageId ?? null);
  const session = signal<string | null>(null);
  const draft = signal({ open: false });
  const settings = signal(state.props.isSettingsDialogOpen ?? false);
  let closeTab: (() => void) | null = null;
  const closeSurfaces = () => {
    probe(`main-layout:closed:${JSON.stringify(surfacePages())}`)();
    surfacePages.set([]);
    guest.set(null);
  };
  const register: NonNullable<MainLayoutProps["registerCloseTabTarget"]> = (close, _main, priority) => {
    probe(`main-layout:close-target:${priority}`)();
    closeTab = close;
    return () => { closeTab = null; };
  };
  return (
    <>
      <View class="flex-row flex-wrap gap-1">
        <Button testID="main-layout-select-session" variant="outline" size="sm" label="Select session" onPress={() => session.set("ses_fixture")} />
        <Button testID="main-layout-open-draft" variant="outline" size="sm" label="Open draft" onPress={() => draft.set({ open: true })} />
        <Button testID="main-layout-close-tab" variant="outline" size="sm" label="Close tab" onPress={() => closeTab?.()} />
      </View>
      <View testID="main-layout-frame" style={{ width: state.width, height: mainLayoutHeight, direction: state.direction ?? "ltr" }}>
        <MainLayout testID="main-layout" {...state.props} surfacePages={surfacePages()} openDialogs={openDialogs()} openGuestPageId={guest()}
          currentSessionId={session()} newSessionDraft={draft()} isSettingsDialogOpen={settings()} setSettingsDialogOpen={settings.set}
          helpDialog={{ sections: helpShortcutSections, tips: helpProTips }}
          closeMainSurfaces={closeSurfaces} registerCloseTabTarget={register}
          closeGuestPage={() => { probe(`main-layout:guest-cleared:${guest()}`)(); guest.set(null); }}
          closeDialog={(dialog) => openDialogs.set(openDialogs().filter((item) => item !== dialog))}
          setChatCovered={(covered) => probe(`main-layout:covered:${covered}`)()} />
      </View>
    </>
  );
}

export function MainLayoutFixture() {
  const state = signal(mainLayoutStates.find((item) => item.id === host.params.only) ?? mainLayoutStates[0]);
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {host.params.only ? null : (
        <View class="max-w-[1120px] flex-row flex-wrap gap-1">
          {mainLayoutStates.map((item) => <Button testID={`main-layout-case-${item.id}`} variant="outline" size="sm" label={item.id} onPress={() => state.set(item)} />)}
        </View>
      )}
      {mainLayoutStates.map((item) => state() === item ? <Frame state={item} /> : null)}
    </View>
  );
}
