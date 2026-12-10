import { host, mount, Text, View } from "nsh";

import { ButtonFixture } from "./fixtures/button";
import { PauseClockFixture } from "./fixtures/pause-clock";
import { ProviderLogoFixture } from "./fixtures/provider-logo";
import { RadioFixture } from "./fixtures/radio";
import { ResizableSidebarColumnFixture } from "./fixtures/resizable-sidebar-column";
import { RowTooltipFixture } from "./fixtures/row-tooltip";
import { ScrollableOverlayFixture } from "./fixtures/scrollable-overlay";
import { SelectFixture } from "./fixtures/select";
import { SkeletonFixture } from "./fixtures/skeleton";
import { SonnerFixture } from "./fixtures/sonner";
import { SortableTabsStripFixture } from "./fixtures/sortable-tabs-strip";
import { SpinnerFixture } from "./fixtures/spinner";
import { StatusImageFixture } from "./fixtures/status-image";
import { SwitchFixture } from "./fixtures/switch";
import { TextFixture } from "./fixtures/text";
import { TextareaFixture } from "./fixtures/textarea";
import { TooltipFixture } from "./fixtures/tooltip";
import { UpdateDialogFixture } from "./fixtures/update-dialog";
import { ChatFixture, SettingsFixture } from "./fixtures/screens";

const fixtures = new Map([
  ["button", ButtonFixture],
  ["chat", ChatFixture],
  ["settings", SettingsFixture],
  ["pause-clock", PauseClockFixture],
  ["provider-logo", ProviderLogoFixture],
  ["radio", RadioFixture],
  ["resizable-sidebar-column", ResizableSidebarColumnFixture],
  ["row-tooltip", RowTooltipFixture],
  ["scrollable-overlay", ScrollableOverlayFixture],
  ["select", SelectFixture],
  ["skeleton", SkeletonFixture],
  ["sonner", SonnerFixture],
  ["sortable-tabs-strip", SortableTabsStripFixture],
  ["spinner", SpinnerFixture],
  ["status-image", StatusImageFixture],
  ["switch", SwitchFixture],
  ["text", TextFixture],
  ["textarea", TextareaFixture],
  ["tooltip", TooltipFixture],
  ["update-dialog", UpdateDialogFixture],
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
