import { host, mount, Text, View } from "nsh";

import { ButtonFixture } from "./fixtures/button";
import { ComposerFixture } from "./fixtures/composer";
import { I18nFixture } from "./fixtures/i18n";
import { DateTimeClockFixture, DateTimeFixture, DateTimeOpenFixture } from "./fixtures/date-time";
import { DialogFixture, DialogFullFixture, DialogRtlFixture, DialogSheetFixture } from "./fixtures/dialog";
import { DiffCountFixture } from "./fixtures/diff-count";
import { DropdownMenuFixture, DropdownMenuKeyboardFixture, DropdownMenuLongFixture } from "./fixtures/dropdown-menu";
import { DropdownTriggerFixture } from "./fixtures/dropdown-trigger";
import { ErrorBoundaryDetailsFixture, ErrorBoundaryFixture } from "./fixtures/error-boundary";
import { FileContentSearchFixture } from "./fixtures/file-content-search";
import { HelpDialogFixture } from "./fixtures/help-dialog";
import { MemoryDebugCopyFailsFixture, MemoryDebugFixture, MemoryDebugRequestsFixture, MemoryDebugStreamingFixture } from "./fixtures/memory-debug";
import { InputFixture } from "./fixtures/input";
import { JsonTreeBehaviorFixture, JsonTreeFixture } from "./fixtures/json-tree";
import { KeepAliveFixture } from "./fixtures/keep-alive";
import { fireworksFixtures, FireworksTriggerFixture } from "./fixtures/fireworks";
import { LevitatingLogoFixture, LevitatingLogoMotionFixture } from "./fixtures/levitating-logo";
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
import { SelectionFixture } from "./fixtures/selection";

const fixtures = new Map([
  ["button", ButtonFixture],
  ["dropdown-menu", DropdownMenuFixture],
  ["dropdown-menu-keyboard", DropdownMenuKeyboardFixture],
  ["dropdown-menu-long", DropdownMenuLongFixture],
  ["dropdown-trigger", DropdownTriggerFixture],
  ["input", InputFixture],
  ["json-tree", JsonTreeFixture],
  ["json-tree-behavior", JsonTreeBehaviorFixture],
  ...fireworksFixtures,
  ["fireworks-trigger", FireworksTriggerFixture],
  ["levitating-logo", LevitatingLogoFixture],
  ["levitating-logo-motion", LevitatingLogoMotionFixture],
  ["diff-count", DiffCountFixture],
  ["match-highlight", MatchHighlightFixture],
  ["openchamber-logo", OpenChamberLogoFixture],
  ["mobile-sheet-list", MobileSheetListFixture],
  ["mobile-overlay-panel", MobileOverlayPanelFixture],
  ["mobile-header", MobileHeaderFixture],
  ["keep-alive", KeepAliveFixture],
  ["overlay-scrollbar", OverlayScrollbarFixture],
  ["overlay-scrollbar-live", OverlayScrollbarLiveFixture],
  ["date-time", DateTimeFixture],
  ["date-time-open", DateTimeOpenFixture],
  ["date-time-clock", DateTimeClockFixture],
  ["number-input", NumberInputFixture],
  ["number-input-mobile", NumberInputMobileFixture],
  ["number-input-behavior", NumberInputBehaviorFixture],
  ["dialog", DialogFixture],
  ["dialog-full", DialogFullFixture],
  ["dialog-sheet", DialogSheetFixture],
  ["dialog-rtl", DialogRtlFixture],
  ["error-boundary", ErrorBoundaryFixture],
  ["error-boundary-details", ErrorBoundaryDetailsFixture],
  ["heap-snapshot", HeapSnapshotFixture],
  ["help-dialog", HelpDialogFixture],
  ["file-search", FileContentSearchFixture],
  ["file-search-results", FileContentSearchFixture],
  ["file-search-busy", FileContentSearchFixture],
  ["memory-debug", MemoryDebugFixture],
  ["memory-debug-streaming", MemoryDebugStreamingFixture],
  ["memory-debug-requests", MemoryDebugRequestsFixture],
  ["memory-debug-copy-fails", MemoryDebugCopyFailsFixture],
  ["heap-snapshot-local", HeapSnapshotLocalFixture],
  ["status-dialog", StatusDialogFixture],
  ["status-dialog-empty", StatusDialogEmptyFixture],
  ["chat", ChatFixture],
  ["composer", ComposerFixture],
  ["i18n", I18nFixture],
  ["selection", SelectionFixture],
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
