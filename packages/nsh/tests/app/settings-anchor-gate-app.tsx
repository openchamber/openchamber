import "../../src/host/install";

import { mount, signal, View } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { SETTINGS_PAGE_REGISTRY } from "../../src/app/settings-pages/pages";
import { SettingsApp } from "../../src/app/settings/SettingsApp";

const open = signal(false);

globalThis.fetch = async (input) => {
  const path = new URL(input instanceof Request ? input.url : String(input), "http://test.invalid").pathname;
  if (path.endsWith("/api/info")) return Response.json({ version: "2.5.0", pid: 1, urls: [], paths: { tmp: "/tmp" } });
  if (path.endsWith("/api/config/skill-mcp")) return Response.json({ enabled: true });
  return Response.json({});
};

useUIStore.getState().setSettingsPage("skills.installed");

mount(() => (
  <View class="flex-1">
    <SettingsApp open={open()} pages={SETTINGS_PAGE_REGISTRY} />
    <View testID="open" onPress={() => open.set(true)} style={{ width: 20, height: 20 }} />
  </View>
));
