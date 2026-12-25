import "../../src/host/install";

import { mount, signal, Storage, View } from "nsh";

import { registerRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import type { RuntimeAPIs } from "@/lib/api/types";
import { useI18nStore } from "@/lib/i18n/store";

import { SETTINGS_PAGES } from "../../src/app/settings-pages";
import { bridgeI18n } from "../../src/state/i18n-bridge";

bridgeI18n();

// SAFETY: the page reads only the platform; every other runtime API stays unregistered, so a call to one fails the test.
registerRuntimeAPIs({ runtime: { platform: "web", isDesktop: false, isVSCode: false } } as RuntimeAPIs);

const shown = signal(true);
let silent = false;
const toggle = () => {
  silent = true;
  shown.set(!shown());
};

let settings = { pwaAppName: "Workshop", pwaOrientation: "portrait" };
globalThis.fetch = async (input, init) => {
  const path = new URL(input instanceof Request ? input.url : String(input), "http://test.invalid").pathname;
  if (path !== "/api/config/settings") return Response.json({});
  if (init?.body) {
    settings = { ...settings, ...JSON.parse(String(init.body)) };
    void Storage.setItem("saved", JSON.stringify(settings));
  }
  if (silent && !init?.body) return new Promise<Response>(() => {});
  return Response.json(settings);
};

const Page = SETTINGS_PAGES.appearance;

mount(() => (
  <View class="flex-1">
    <View testID="language-from-server" onPress={() => void useI18nStore.getState().applyProfileLocale("de")} style={{ width: 20, height: 20 }} />
    <View testID="toggle" onPress={toggle} style={{ width: 20, height: 20 }} />
    {shown() ? <Page testID="page" /> : null}
  </View>
));
