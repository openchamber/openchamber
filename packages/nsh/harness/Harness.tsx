import { host, mount, Text, View } from "nsh";
import { AboutLogoFixture } from "./fixtures/about-logo";
import { AboutDialogFailureFixture, AboutDialogFixture } from "./fixtures/about-dialog";
import { AttachedOverlayScrollbarFixture } from "./fixtures/attached-overlay-scrollbar";
import { ContextUsageDisplayFixture } from "./fixtures/context-usage-display";
import { ActionToolbarFixture } from "./fixtures/action-toolbar";
import { CodeMirrorEditorFixture } from "./fixtures/code-mirror-editor";
import { CommandPaletteFixture } from "./fixtures/command-palette";

import { BusyDotsFixture } from "./fixtures/busy-dots";
import { ButtonFixture } from "./fixtures/button";
import { CardFixture } from "./fixtures/card";
import { CheckboxFixture } from "./fixtures/checkbox";
import { CollapsibleFixture } from "./fixtures/collapsible";
import { ColumnResizeHandleFixture } from "./fixtures/column-resize-handle";
import { CommandFixture } from "./fixtures/command";
import { ConfirmDialogFixture } from "./fixtures/confirm-dialog";
import { ContentStateFixture } from "./fixtures/content-state";
import { ContextMenuFixture } from "./fixtures/context-menu";
import { DateTimeClockFixture, DateTimeFixture, DateTimeOpenFixture } from "./fixtures/date-time";
import { DialogFixture, DialogFullFixture, DialogRtlFixture, DialogSheetFixture } from "./fixtures/dialog";
import { DiffCountFixture } from "./fixtures/diff-count";
import { DropdownMenuFixture, DropdownMenuLongFixture } from "./fixtures/dropdown-menu";
import { DropdownTriggerFixture } from "./fixtures/dropdown-trigger";
import { ErrorBoundaryDetailsFixture, ErrorBoundaryFixture } from "./fixtures/error-boundary";
import { HelpDialogFixture } from "./fixtures/help-dialog";
import { InputFixture } from "./fixtures/input";
import { KeepAliveFixture } from "./fixtures/keep-alive";
import { MatchHighlightFixture } from "./fixtures/match-highlight";
import { MobileHeaderFixture } from "./fixtures/mobile-header";
import { MobileOverlayPanelFixture } from "./fixtures/mobile-overlay-panel";
import { MobileSheetListFixture } from "./fixtures/mobile-sheet-list";
import { NumberInputBehaviorFixture, NumberInputFixture, NumberInputMobileFixture } from "./fixtures/number-input";
import { OpenChamberLogoFixture } from "./fixtures/openchamber-logo";
import { HeapSnapshotFixture, HeapSnapshotLocalFixture, StatusDialogEmptyFixture, StatusDialogFixture } from "./fixtures/opencode-status";
import { OverlayScrollbarFixture, OverlayScrollbarLiveFixture } from "./fixtures/overlay-scrollbar";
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
import { StartupOverlaysFixture } from "./fixtures/startup-overlays";
import { SwitchFixture } from "./fixtures/switch";
import { TooltipFixture } from "./fixtures/tooltip";

const fixtures = new Map([
  ["about-logo", AboutLogoFixture],
  ["about-dialog", AboutDialogFixture],
  ["about-dialog-unavailable", AboutDialogFailureFixture],
  ["attached-overlay-scrollbar", AttachedOverlayScrollbarFixture],
  ["context-usage-display", ContextUsageDisplayFixture],
  ["action-toolbar", ActionToolbarFixture],
  ["code-mirror-editor", CodeMirrorEditorFixture],
  ["command-palette", CommandPaletteFixture],
  ["busy-dots", BusyDotsFixture],
  ["button", ButtonFixture],
  ["card", CardFixture],
  ["chat", ChatFixture],
  ["checkbox", CheckboxFixture],
  ["collapsible", CollapsibleFixture],
  ["column-resize-handle", ColumnResizeHandleFixture],
  ["command", CommandFixture],
  ["confirm-dialog", ConfirmDialogFixture],
  ["content-state", ContentStateFixture],
  ["context-menu", ContextMenuFixture],
  ["date-time", DateTimeFixture],
  ["date-time-clock", DateTimeClockFixture],
  ["date-time-open", DateTimeOpenFixture],
  ["dialog", DialogFixture],
  ["dialog-full", DialogFullFixture],
  ["dialog-rtl", DialogRtlFixture],
  ["dialog-sheet", DialogSheetFixture],
  ["diff-count", DiffCountFixture],
  ["dropdown-menu", DropdownMenuFixture],
  ["dropdown-menu-long", DropdownMenuLongFixture],
  ["dropdown-trigger", DropdownTriggerFixture],
  ["error-boundary", ErrorBoundaryFixture],
  ["error-boundary-details", ErrorBoundaryDetailsFixture],
  ["heap-snapshot", HeapSnapshotFixture],
  ["heap-snapshot-local", HeapSnapshotLocalFixture],
  ["help-dialog", HelpDialogFixture],
  ["input", InputFixture],
  ["keep-alive", KeepAliveFixture],
  ["match-highlight", MatchHighlightFixture],
  ["mobile-header", MobileHeaderFixture],
  ["mobile-overlay-panel", MobileOverlayPanelFixture],
  ["mobile-sheet-list", MobileSheetListFixture],
  ["number-input", NumberInputFixture],
  ["number-input-behavior", NumberInputBehaviorFixture],
  ["number-input-mobile", NumberInputMobileFixture],
  ["openchamber-logo", OpenChamberLogoFixture],
  ["overlay-scrollbar", OverlayScrollbarFixture],
  ["overlay-scrollbar-live", OverlayScrollbarLiveFixture],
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
  ["startup-overlays", StartupOverlaysFixture],
  ["status-dialog", StatusDialogFixture],
  ["status-dialog-empty", StatusDialogEmptyFixture],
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
