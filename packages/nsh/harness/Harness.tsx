import { host, mount, Text, View } from "nsh";

import { ButtonFixture } from "./fixtures/button";
import { DateTimeClockFixture, DateTimeFixture, DateTimeOpenFixture } from "./fixtures/date-time";
import { InputFixture } from "./fixtures/input";
import { NumberInputBehaviorFixture, NumberInputFixture, NumberInputMobileFixture } from "./fixtures/number-input";
import { ChatFixture, SettingsFixture } from "./fixtures/screens";

const fixtures = new Map([
  ["button", ButtonFixture],
  ["input", InputFixture],
  ["date-time", DateTimeFixture],
  ["date-time-open", DateTimeOpenFixture],
  ["date-time-clock", DateTimeClockFixture],
  ["number-input", NumberInputFixture],
  ["number-input-mobile", NumberInputMobileFixture],
  ["number-input-behavior", NumberInputBehaviorFixture],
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
