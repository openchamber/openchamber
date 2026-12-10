import { host, mount, Text, View } from "nsh";

import { ButtonFixture } from "./fixtures/button";
import { DiffCountFixture } from "./fixtures/diff-count";
import { InputFixture } from "./fixtures/input";
import { MatchHighlightFixture } from "./fixtures/match-highlight";
import { MobileSheetListFixture } from "./fixtures/mobile-sheet-list";
import { OpenChamberLogoFixture } from "./fixtures/openchamber-logo";
import { ChatFixture, SettingsFixture } from "./fixtures/screens";

const fixtures = new Map([
  ["button", ButtonFixture],
  ["input", InputFixture],
  ["diff-count", DiffCountFixture],
  ["match-highlight", MatchHighlightFixture],
  ["openchamber-logo", OpenChamberLogoFixture],
  ["mobile-sheet-list", MobileSheetListFixture],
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
