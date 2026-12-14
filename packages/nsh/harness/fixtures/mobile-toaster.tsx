import { cleanup, effect, host, keymap, platform, signal, View } from "nsh";

import { applyLocale, locale, showLocale, t } from "../../src/lib/i18n";
import { MobileToaster } from "../../src/ui/mobile-toaster";
import {
  MOBILE_TOASTER_DURATION_MS,
  MOBILE_TOASTER_SETTINGS_FILE,
  MOBILE_TOASTER_UPDATE_VERSION,
  mobileToasterState,
  mobileToasterStates,
} from "../../src/ui/mobile-toaster.states";
import { toast } from "../../src/ui/toast";
import { probe } from "../probe";

export function MobileToasterFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const state = mobileToasterState(String(host.params.state ?? host.params.unit));
  const pan = signal(state.visualViewportOffsetTop ?? 0);
  const dismissed = signal(false);
  const duration = Number(host.params.duration ?? MOBILE_TOASTER_DURATION_MS);
  host.on<number>("mobile-toaster-pan", (offset) => {
    if (Number.isFinite(offset)) pan.set(offset);
  });
  effect(() => keymap.bind("f9", () => pan.set(pan() > 0 ? 0 : 312.4), { when: "always" }));

  let mounted = true;
  cleanup(() => {
    mounted = false;
    if (state.kind) toast.dismiss(state.id, "default");
  });

  const show = () => {
    if (!mounted || !state.kind) return;
    const title = state.details === "settings"
      ? t("settings.files.reset.title")
      : t("mobileUpdate.toast.available.title");
    const description = state.details === "settings"
      ? t("settings.files.reset.description", { files: MOBILE_TOASTER_SETTINGS_FILE })
      : state.details === "update"
        ? t("mobileUpdate.toast.available.description", { version: MOBILE_TOASTER_UPDATE_VERSION })
        : undefined;
    const action = state.actions
      ? { label: t("mobileUpdate.toast.actions.download"), onClick: probe("action") }
      : state.kind === "error" || state.kind === "warning"
        ? { label: t("mobile.connectionDebug.copy"), onClick: probe("action") }
        : undefined;
    const publish = state.kind === "default" ? toast : toast[state.kind];
    publish(title, {
      id: state.id,
      description,
      duration,
      action,
      cancel: state.actions ? { label: t("dialog.common.actions.cancel"), onClick: probe("cancel") } : undefined,
      onDismiss: () => {
        if (!mounted) return;
        probe("dismissed")();
        dismissed.set(true);
      },
    });
  };
  if (state.locale && state.locale !== locale()) void showLocale(state.locale).then(show);
  else {
    applyLocale(state.locale ?? "en");
    show();
  }

  return (
    <View testID="fixture" class="flex-1 w-full bg-background">
      <View testID={`${state.id}-frame`} class="flex-1 w-full">
        <MobileToaster safeAreaTop={state.safeAreaTop} visualViewportOffsetTop={pan()} />
        {dismissed() ? <View testID={`${state.id}-dismissed`} class="absolute bottom-0 start-0 size-px" /> : null}
      </View>
    </View>
  );
}

export const mobileToasterFixtures = ["mobile-toaster", ...mobileToasterStates.map(({ id }) => id)]
  .map((id) => [id, MobileToasterFixture] as const);
