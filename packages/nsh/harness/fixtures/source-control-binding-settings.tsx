import { cleanup, host, signal, View } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { direction, locale, showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { RepositoryConfigurationDialog } from "../../src/ui/source-control-binding-settings";
import { repositoryConfigurationState } from "../../src/ui/source-control-binding-settings.states";
import { probe } from "../probe";

export function RepositoryConfigurationDialogFixture() {
  const state = repositoryConfigurationState(String(host.params.state ?? ""));
  const { id } = state;
  const open = signal(state.props.open);
  const ready = () => locale() === state.locale;
  if (!ready()) void showLocale(state.locale);

  useUIStore.setState({ settingsPage: "appearance", isSettingsDialogOpen: false });
  cleanup(useUIStore.subscribe((next, previous) => {
    if (previous.settingsPage !== next.settingsPage) probe(`${id}:page:${next.settingsPage}`)();
    if (previous.isSettingsDialogOpen !== next.isSettingsDialogOpen) {
      probe(`${id}:settings:${next.isSettingsDialogOpen}:repository:${open()}`)();
    }
  }));
  const changeOpen = (next: boolean) => {
    probe(`${id}:open:${next}`)();
    open.set(next);
  };

  return (
    <View testID="fixture" class="bg-background text-foreground" style={{ width: state.width, height: state.height, direction: direction() }}>
      {ready() ? (
        <>
          <View testID={`${id}-frame`} accessibilityElementsHidden={open()} class="items-start p-4">
            <Button
              testID={`${id}-trigger`}
              label={t("gitView.context.configure")}
              variant="outline"
              onPress={() => changeOpen(true)}
            />
          </View>
          <RepositoryConfigurationDialog {...state.props} testID={id} open={open()} onOpenChange={changeOpen} />
        </>
      ) : null}
    </View>
  );
}
