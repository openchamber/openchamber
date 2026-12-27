import "../../src/host/install";

import { host, mount, signal, Text, View } from "nsh";

import { AppLinkSecuritySettingsFixture } from "../../harness/fixtures/app-link-security-settings";
import { ChatSettingsFixture } from "../../harness/fixtures/chat-settings";
import { ExtensionsPageFixture } from "../../harness/fixtures/extensions-page";
import { IntegrationsPageFixture } from "../../harness/fixtures/integrations-page";
import { MagicPromptsPageFixture } from "../../harness/fixtures/magic-prompts-page";
import { OpenCodeCliSettingsFixture } from "../../harness/fixtures/open-code-cli-settings";
import { SkillsCatalogPageFixture } from "../../harness/fixtures/skills-catalog-page";
import { TunnelSettingsFixture } from "../../harness/fixtures/tunnel-settings";
import { bridgeI18n } from "../../src/state/i18n-bridge";
import { revealSettingsAnchor } from "../../src/ui/settings-anchors";

bridgeI18n();

const pages = new Map([
  ["app-link-security-settings", AppLinkSecuritySettingsFixture],
  ["chat-settings", ChatSettingsFixture],
  ["extensions-page", ExtensionsPageFixture],
  ["integrations-page", IntegrationsPageFixture],
  ["magic-prompts-page", MagicPromptsPageFixture],
  ["open-code-cli-settings", OpenCodeCliSettingsFixture],
  ["skills-catalog-page", SkillsCatalogPageFixture],
  ["tunnel-settings", TunnelSettingsFixture],
]);

function App() {
  const items = String(host.params.items ?? "").split(",");
  const found = signal("");
  const Page = pages.get(String(host.params.unit));
  return (
    <View class="flex-1 bg-background">
      <View testID="find" role="button" onPress={() => found.set(items.filter((item) => revealSettingsAnchor(item)).join(","))}><Text testID="found">{`found:${found()}`}</Text></View>
      {Page ? <Page /> : null}
    </View>
  );
}

mount(App);
