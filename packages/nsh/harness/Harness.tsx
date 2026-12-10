import { host, mount, Text, View } from "nsh";

import { ButtonFixture } from "./fixtures/button";
import { DateTimeClockFixture, DateTimeFixture, DateTimeOpenFixture } from "./fixtures/date-time";
import { DiffCountFixture } from "./fixtures/diff-count";
import { DropdownMenuFixture, DropdownMenuLongFixture } from "./fixtures/dropdown-menu";
import { DropdownMenuKeyboardFixture } from "./fixtures/dropdown-menu";
import { DropdownTriggerFixture } from "./fixtures/dropdown-trigger";
import { InputFixture } from "./fixtures/input";
import { fireworksFixtures, FireworksTriggerFixture } from "./fixtures/fireworks";
import { LevitatingLogoFixture, LevitatingLogoMotionFixture } from "./fixtures/levitating-logo";
import { MatchHighlightFixture } from "./fixtures/match-highlight";
import { MobileSheetListFixture } from "./fixtures/mobile-sheet-list";
import { NumberInputBehaviorFixture, NumberInputFixture, NumberInputMobileFixture } from "./fixtures/number-input";
import { OpenChamberLogoFixture } from "./fixtures/openchamber-logo";
import { OverlayScrollbarFixture, OverlayScrollbarLiveFixture } from "./fixtures/overlay-scrollbar";
import { ChatFixture, SettingsFixture } from "./fixtures/screens";

const fixtures = new Map([
  ["button", ButtonFixture],
  ["dropdown-menu", DropdownMenuFixture],
  ["dropdown-menu-keyboard", DropdownMenuKeyboardFixture],
  ["dropdown-menu-long", DropdownMenuLongFixture],
  ["dropdown-trigger", DropdownTriggerFixture],
  ["input", InputFixture],
  ...fireworksFixtures,
  ["fireworks-trigger", FireworksTriggerFixture],
  ["levitating-logo", LevitatingLogoFixture],
  ["levitating-logo-motion", LevitatingLogoMotionFixture],
  ["diff-count", DiffCountFixture],
  ["match-highlight", MatchHighlightFixture],
  ["openchamber-logo", OpenChamberLogoFixture],
  ["mobile-sheet-list", MobileSheetListFixture],
  ["overlay-scrollbar", OverlayScrollbarFixture],
  ["overlay-scrollbar-live", OverlayScrollbarLiveFixture],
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
