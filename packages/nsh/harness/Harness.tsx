import { host, mount, Text, View } from "nsh";

import { ButtonFixture } from "./fixtures/button";
import { I18nFixture } from "./fixtures/i18n";

const fixtures = new Map([
  ["button", ButtonFixture],
  ["i18n", I18nFixture],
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
