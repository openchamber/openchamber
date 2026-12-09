import { host, mount, Text, View } from "nsh";

import { ButtonFixture } from "./fixtures/button";
import { ComposerFixture } from "./fixtures/composer";

const fixtures = new Map([
  ["button", ButtonFixture],
  ["composer", ComposerFixture],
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
