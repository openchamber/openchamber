import { host, signal, Text, View } from "nsh";

import { useVoiceTab } from "@/components/sections/openchamber/voiceSettingsTabs";

import { t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { SettingsView } from "../../src/ui/settings-view";
import type { SettingsViewProps } from "../../src/ui/settings-view";
import { settingsFrameHeight, settingsPages, settingsViewStates, voiceCases } from "../../src/ui/settings-view.states";
import type { SettingsViewState } from "../../src/ui/settings-view.states";
import { probe } from "../probe";

const TUNNEL: SettingsViewState = { id: "tunnel", slug: "about", width: 820, props: { forceMobile: false, visiblePageSlugs: ["about", "tunnel"] } };
const PHONE_VOICE: SettingsViewState = { id: "phone-voice", slug: "voice", width: 345, props: { forceMobile: true, initialMobileStage: "page-content", visiblePageSlugs: ["voice"] } };
const AHEAD: SettingsViewState = { id: "ahead", slug: "about", width: 820, props: { forceMobile: false, visiblePageSlugs: ["about", "chat", "shortcuts", "routing", "git"] } };
const AHEAD_PAGES: NonNullable<SettingsViewProps["pages"]> = [
  { slug: "about", group: "general", kind: "single", icon: "settings-3" },
  { slug: "chat", group: "general", kind: "single", icon: "settings-3" },
  { slug: "routing", group: "general", kind: "single", icon: "settings-3" },
  { slug: "shortcuts", group: "general", kind: "single", icon: "settings-3" },
  { slug: "git", group: "projects", kind: "single", icon: "settings-3" },
];

function SettingsFrame({ state }: { state: SettingsViewState }) {
  const voice = signal<typeof voiceCases[number]>(voiceCases[0]);
  const page = signal(state.slug);
  const tts = () => voice().voiceProvider === "openai-compatible" && (voice().showMessageTTSButtons || voice().autoReadAloudEnabled);
  const getSearchResults: NonNullable<SettingsViewProps["getSearchResults"]> = (query) => {
    if (query === "endpoint path" && state.props.visiblePageSlugs.includes("voice")) {
      return [
        ...(tts() ? ["voice.tts-endpoint-path"] : []),
        ...(voice().dictationEnabled ? ["voice.stt-endpoint-path"] : []),
      ].map((id) => ({
        id, page: "voice", title: t("settings.voice.page.field.endpointPath"),
        description: t("settings.voice.page.field.endpointPathHint"), pageTitle: t("settings.page.voice.title"),
      }));
    }
    if (query === "add server" && state.props.visiblePageSlugs.includes("mcp")) return [{
      id: "mcp.create", page: "mcp", title: t("settings.mcp.sidebar.actions.addServerTitle"),
      description: null, pageTitle: t("settings.page.mcp.title"),
    }];
    return [];
  };
  return (
    <>
      {state.id.startsWith("voice") ? (
        <View class="flex-row flex-wrap gap-1">
          {voiceCases.map((item) => <Button testID={`settings-voice-${item.id}`} variant="outline" size="sm" label={item.id} onPress={() => voice.set(item)} />)}
        </View>
      ) : null}
      <View testID="settings-view-frame" style={{ width: state.width, height: settingsFrameHeight, direction: state.direction ?? "ltr" }}>
        <SettingsView testID="settings-view" {...state.props} settingsSlug={page()} pages={state === AHEAD ? AHEAD_PAGES : settingsPages}
          setSettingsPage={(value) => { page.set(value); probe(`settings-view:page:${value}`)(); }}
          getSearchResults={getSearchResults}
          renderPage={state === AHEAD ? (slug) => <Text testID={`built-${slug}`}>{slug}</Text> : undefined}
          prepareSearchTarget={(result, options) => {
            probe(`settings-view:target:${result.page}:${result.id}`)();
            if (options) probe(`settings-view:mcp-protocol:${options.mcpProtocol}`)();
            return result.id === "mcp.create" ? "mcp.server" : result.id;
          }}
          revealSearchItem={(id) => probe(`settings-view:reveal:${id}`)()}
          onClose={probe("settings-view:close")} />
      </View>
    </>
  );
}

export function SettingsViewFixture() {
  if (host.params.only === PHONE_VOICE.id) useVoiceTab.setState({ tab: "recognition" });
  const state = signal([...settingsViewStates, TUNNEL, PHONE_VOICE, AHEAD].find((item) => item.id === host.params.only) ?? settingsViewStates[0]);
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {host.params.only ? null : (
        <View class="max-w-[820px] flex-row flex-wrap gap-1">
          {settingsViewStates.map((item) => <Button testID={`settings-case-${item.id}`} variant="outline" size="sm" label={item.id} onPress={() => state.set(item)} />)}
        </View>
      )}
      {[...settingsViewStates, TUNNEL, PHONE_VOICE, AHEAD].map((item) => state() === item ? <SettingsFrame state={item} /> : null)}
    </View>
  );
}
