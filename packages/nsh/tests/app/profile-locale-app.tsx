import "../../src/host/install";

import { mount, signal, Text, View } from "nsh";

import { useI18nStore } from "@/lib/i18n/store";

import { followProfileLocale } from "../../src/app/profile-locale";
import { loadLocale, setLocale, t } from "../../src/lib/i18n";
import { bridgeI18n } from "../../src/state/i18n-bridge";

bridgeI18n();
followProfileLocale();

const settled = signal(false);

async function thereAndBack() {
  const { applyProfileLocale } = useI18nStore.getState();
  await applyProfileLocale("uk");
  await applyProfileLocale("en");
  await loadLocale("uk");
  settled.set(true);
}

function App() {
  return (
    <View class="h-[200px] w-[390px]">
      <Text testID="text">{t("sessions.scheduledTasks.editor.actions.save")}</Text>
      <Text testID="chosen" onPress={() => void setLocale("de")}>choose German</Text>
      <Text testID="profile" onPress={() => void useI18nStore.getState().applyProfileLocale("uk")}>profile in Ukrainian</Text>
      <Text testID="there-and-back" onPress={() => void thereAndBack()}>there and back</Text>
      <Text>{settled() ? "settled" : "waiting"}</Text>
    </View>
  );
}

mount(App);
