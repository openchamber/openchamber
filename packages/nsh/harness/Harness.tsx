import { host, mount, Text, View } from "nsh";

import { ButtonFixture } from "./fixtures/button";
import { ComposerFixture } from "./fixtures/composer";
import { I18nFixture } from "./fixtures/i18n";
import { ChatFixture, SettingsFixture } from "./fixtures/screens";
import { SelectionFixture } from "./fixtures/selection";

const fixtures = new Map([
  ["button", ButtonFixture],
  ["chat", ChatFixture],
  ["composer", ComposerFixture],
  ["i18n", I18nFixture],
  ["selection", SelectionFixture],
  ["settings", SettingsFixture],
]);

function Harness() {
  const unit = String(host.params.unit ?? "");
  const Fixture = fixtures.get(unit);
  return (
    <View class="flex-1 items-start bg-background">
      {Fixture ? <Fixture /> : <Text>{`unknown unit: ${unit}`}</Text>}
    </View>
  );
}

mount(Harness);
