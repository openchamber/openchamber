import { host, mount, Text, View } from "nsh";

import { ButtonFixture } from "./fixtures/button";
import { DropdownMenuFixture, DropdownMenuLongFixture } from "./fixtures/dropdown-menu";
import { DropdownTriggerFixture } from "./fixtures/dropdown-trigger";
import { InputFixture } from "./fixtures/input";
import { ChatFixture, SettingsFixture } from "./fixtures/screens";

const fixtures = new Map([
  ["button", ButtonFixture],
  ["dropdown-menu", DropdownMenuFixture],
  ["dropdown-menu-long", DropdownMenuLongFixture],
  ["dropdown-trigger", DropdownTriggerFixture],
  ["input", InputFixture],
  ["chat", ChatFixture],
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
