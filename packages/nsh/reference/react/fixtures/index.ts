import { ButtonFixture } from "./button";
import { DateTimeFixture, DateTimeOpenFixture } from "./date-time";
import { DialogFixture, DialogFullFixture } from "./dialog";
import { DiffCountFixture } from "./diff-count";
import { DropdownMenuFixture } from "./dropdown-menu";
import { DropdownTriggerFixture } from "./dropdown-trigger";
import { ErrorBoundaryDetailsFixture, ErrorBoundaryFixture } from "./error-boundary";
import { FileSearchBusyFixture, FileSearchFixture, FileSearchResultsFixture } from "./file-content-search";
import { HelpDialogFixture } from "./help-dialog";
import { MemoryDebugFixture, MemoryDebugRequestsFixture, MemoryDebugStreamingFixture } from "./memory-debug";
import { InputFixture } from "./input";
import { JsonTreeFixture } from "./json-tree";
import { fireworksFixtures } from "./fireworks";
import { LevitatingLogoFixture } from "./levitating-logo";
import { MatchHighlightFixture } from "./match-highlight";
import { MobileHeaderFixture } from "./mobile-header";
import { MobileOverlayPanelFixture } from "./mobile-overlay-panel";
import { MobileSheetListFixture } from "./mobile-sheet-list";
import { NumberInputFixture, NumberInputMobileFixture } from "./number-input";
import { OpenChamberLogoFixture } from "./openchamber-logo";
import { HeapSnapshotFixture, StatusDialogEmptyFixture, StatusDialogFixture } from "./opencode-status";
import { OverlayScrollbarFixture } from "./overlay-scrollbar";
import { PauseClockFixture } from "./pause-clock";
import { ProviderLogoFixture } from "./provider-logo";
import { RadioFixture } from "./radio";
import { ResizableSidebarColumnFixture } from "./resizable-sidebar-column";
import { RowTooltipFixture } from "./row-tooltip";
import { ScrollableOverlayFixture } from "./scrollable-overlay";
import { SelectFixture } from "./select";
import { SkeletonFixture } from "./skeleton";
import { SonnerFixture } from "./sonner";
import { SortableTabsStripFixture } from "./sortable-tabs-strip";
import { SpinnerFixture } from "./spinner";
import { StatusImageFixture } from "./status-image";
import { SwitchFixture } from "./switch";
import { TextFixture } from "./text";
import { TextareaFixture } from "./textarea";
import { TooltipFixture } from "./tooltip";
import { UpdateDialogFixture } from "./update-dialog";

export const fixtures = new Map([
  ["button", ButtonFixture],
  ["dropdown-menu", DropdownMenuFixture],
  ["dropdown-trigger", DropdownTriggerFixture],
  ["input", InputFixture],
  ["json-tree", JsonTreeFixture],
  ...fireworksFixtures,
  ["levitating-logo", LevitatingLogoFixture],
  ["diff-count", DiffCountFixture],
  ["match-highlight", MatchHighlightFixture],
  ["openchamber-logo", OpenChamberLogoFixture],
  ["mobile-sheet-list", MobileSheetListFixture],
  ["mobile-overlay-panel", MobileOverlayPanelFixture],
  ["mobile-header", MobileHeaderFixture],
  ["overlay-scrollbar", OverlayScrollbarFixture],
  ["date-time", DateTimeFixture],
  ["date-time-open", DateTimeOpenFixture],
  ["number-input", NumberInputFixture],
  ["number-input-mobile", NumberInputMobileFixture],
  ["dialog", DialogFixture],
  ["dialog-full", DialogFullFixture],
  ["error-boundary", ErrorBoundaryFixture],
  ["error-boundary-details", ErrorBoundaryDetailsFixture],
  ["heap-snapshot", HeapSnapshotFixture],
  ["help-dialog", HelpDialogFixture],
  ["file-search", FileSearchFixture],
  ["file-search-results", FileSearchResultsFixture],
  ["file-search-busy", FileSearchBusyFixture],
  ["memory-debug", MemoryDebugFixture],
  ["memory-debug-streaming", MemoryDebugStreamingFixture],
  ["memory-debug-requests", MemoryDebugRequestsFixture],
  ["status-dialog", StatusDialogFixture],
  ["status-dialog-empty", StatusDialogEmptyFixture],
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
