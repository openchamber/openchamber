import { host, signal, View } from "nsh";
import { getDeferredSafeStorage } from "@/stores/utils/safeStorage";

import { locale, showLocale, t } from "../../src/lib/i18n";
import { storageReady } from "../../src/state/storage";
import { MobileAppUpdateToast } from "../../src/ui/mobile-app-update-toast";
import {
  mobileAppUpdateToastStates,
  mobileUpdateDismissedKey,
  mobileUpdateFixture,
  mobileUpdateID,
  mobileUpdateOffset,
  mobileUpdateState,
  mobileUpdateToastID,
} from "../../src/ui/mobile-app-update-toast.states";
import { Toaster } from "../../src/ui/sonner";
import { toasterOf } from "../../src/ui/toast";
import { probe } from "../probe";

export function MobileAppUpdateToastFixture() {
  const initial = mobileUpdateState(String(host.params.state ?? ""));
  const active = signal<ReturnType<typeof mobileUpdateState> | undefined>(undefined);
  const storage = getDeferredSafeStorage();
  const toaster = toasterOf();
  const openExternalUrl = (url: string) => {
    probe(`download:${url}`)();
    return Promise.resolve(true);
  };

  const select = async (state: ReturnType<typeof mobileUpdateState>) => {
    if (state.locale !== locale() && !(await showLocale(state.locale))) return;
    if (state.previouslyDismissed && state.props.version) storage.setItem(mobileUpdateDismissedKey, state.props.version);
    active.set(state);
  };
  void storageReady.then(() => select(initial));
  const state = () => active() ?? initial;

  return (
    <View testID="fixture" style={mobileUpdateFixture}>
      <Toaster
        position="top-center"
        layout="banner"
        offset={mobileUpdateOffset(state().width)}
        rtl={state().locale === "ar"}
        closeLabel={t("dialog.common.actions.close")}
        testIDs={{ [mobileUpdateToastID]: mobileUpdateID(state().id) }}
      />
      <MobileAppUpdateToast
        clientPlatform={active()?.props.clientPlatform}
        runtimeType={active()?.props.runtimeType}
        available={active()?.props.available}
        version={active()?.props.version}
        downloadUrl={active()?.props.downloadUrl}
        openExternalUrl={openExternalUrl}
      />
      <View class="absolute bottom-4 start-4 flex-row gap-2">
        {mobileAppUpdateToastStates.map((option) => (
          <View
            class="size-8"
            role="button"
            accessibilityLabel={option.id}
            testID={mobileUpdateID(`select-${option.id}`)}
            onPress={() => void select(option)}
          />
        ))}
      </View>
      <If when={active()}>
        <View testID={mobileUpdateID(`state-${state().id}`)} class="absolute bottom-0 size-px" />
      </If>
      <If when={active() && toaster.shown().length === 0}>
        <View testID={mobileUpdateID("empty")} class="absolute bottom-0 size-px" />
      </If>
    </View>
  );
}
