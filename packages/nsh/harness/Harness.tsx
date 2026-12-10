import { host, mount, Text, View } from "nsh";

import { BusyDotsFixture } from "./fixtures/busy-dots";
import { ButtonFixture } from "./fixtures/button";
import { CardFixture } from "./fixtures/card";
import { CheckboxFixture } from "./fixtures/checkbox";
import { CollapsibleFixture } from "./fixtures/collapsible";
import { ColumnResizeHandleFixture } from "./fixtures/column-resize-handle";
import { CommandFixture } from "./fixtures/command";
import { ContentStateFixture } from "./fixtures/content-state";
import { ContextMenuFixture } from "./fixtures/context-menu";
import { PauseClockFixture } from "./fixtures/pause-clock";
import { ProviderLogoFixture } from "./fixtures/provider-logo";
import { RadioFixture } from "./fixtures/radio";
import { ResizableSidebarColumnFixture } from "./fixtures/resizable-sidebar-column";
import { RowTooltipFixture } from "./fixtures/row-tooltip";
import { ChatFixture, SettingsFixture } from "./fixtures/screens";
import { ScrollableOverlayFixture } from "./fixtures/scrollable-overlay";
import { SelectFixture } from "./fixtures/select";
import { SkeletonFixture } from "./fixtures/skeleton";
import { SpinnerFixture } from "./fixtures/spinner";
import { SwitchFixture } from "./fixtures/switch";
import { TooltipFixture } from "./fixtures/tooltip";

const fixtures = new Map([
  ["busy-dots", BusyDotsFixture],
  ["button", ButtonFixture],
  ["card", CardFixture],
  ["chat", ChatFixture],
  ["checkbox", CheckboxFixture],
  ["collapsible", CollapsibleFixture],
  ["column-resize-handle", ColumnResizeHandleFixture],
  ["command", CommandFixture],
  ["content-state", ContentStateFixture],
  ["context-menu", ContextMenuFixture],
  ["pause-clock", PauseClockFixture],
  ["provider-logo", ProviderLogoFixture],
  ["radio", RadioFixture],
  ["resizable-sidebar-column", ResizableSidebarColumnFixture],
  ["row-tooltip", RowTooltipFixture],
  ["scrollable-overlay", ScrollableOverlayFixture],
  ["select", SelectFixture],
  ["settings", SettingsFixture],
  ["skeleton", SkeletonFixture],
  ["spinner", SpinnerFixture],
  ["switch", SwitchFixture],
  ["tooltip", TooltipFixture],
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
