import { host, mount, Text, View } from "nsh";

import { ButtonFixture } from "./fixtures/button";
import { DateTimeClockFixture, DateTimeFixture, DateTimeOpenFixture } from "./fixtures/date-time";
import { DialogFixture, DialogFullFixture, DialogRtlFixture, DialogSheetFixture } from "./fixtures/dialog";
import { DiffCountFixture } from "./fixtures/diff-count";
import { DropdownMenuFixture, DropdownMenuLongFixture } from "./fixtures/dropdown-menu";
import { DropdownTriggerFixture } from "./fixtures/dropdown-trigger";
import { ErrorBoundaryDetailsFixture, ErrorBoundaryFixture } from "./fixtures/error-boundary";
import { FileContentSearchFixture } from "./fixtures/file-content-search";
import { HelpDialogFixture } from "./fixtures/help-dialog";
import { MemoryDebugCopyFailsFixture, MemoryDebugFixture, MemoryDebugRequestsFixture, MemoryDebugStreamingFixture } from "./fixtures/memory-debug";
import { InputFixture } from "./fixtures/input";
import { MatchHighlightFixture } from "./fixtures/match-highlight";
import { MobileSheetListFixture } from "./fixtures/mobile-sheet-list";
import { NumberInputBehaviorFixture, NumberInputFixture, NumberInputMobileFixture } from "./fixtures/number-input";
import { OpenChamberLogoFixture } from "./fixtures/openchamber-logo";
import { HeapSnapshotFixture, HeapSnapshotLocalFixture, StatusDialogEmptyFixture, StatusDialogFixture } from "./fixtures/opencode-status";
import { OverlayScrollbarFixture, OverlayScrollbarLiveFixture } from "./fixtures/overlay-scrollbar";
import { ChatFixture, SettingsFixture } from "./fixtures/screens";

const fixtures = new Map([
  ["button", ButtonFixture],
  ["dropdown-menu", DropdownMenuFixture],
  ["dropdown-menu-long", DropdownMenuLongFixture],
  ["dropdown-trigger", DropdownTriggerFixture],
  ["input", InputFixture],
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
