import { AboutDialogFixture } from "./about-dialog";
import { AboutLogoFixture } from "./about-logo";
import { ActionToolbarFixture } from "./action-toolbar";
import { AttachedOverlayScrollbarFixture } from "./attached-overlay-scrollbar";
import { BusyDotsFixture } from "./busy-dots";
import { ButtonFixture } from "./button";
import { CardFixture } from "./card";
import { ChangedPathLabelFixture } from "./changed-path-label";
import { CheckboxFixture } from "./checkbox";
import { CodeMirrorEditorFixture } from "./code-mirror-editor";
import { CollapsibleFixture } from "./collapsible";
import { ColumnResizeHandleFixture } from "./column-resize-handle";
import { CommandFixture } from "./command";
import { CommandPaletteFixture } from "./command-palette";
import { ConfirmDialogFixture } from "./confirm-dialog";
import { ContentStateFixture } from "./content-state";
import { ContextMenuFixture } from "./context-menu";
import { ContextUsageDisplayFixture } from "./context-usage-display";
import { DateTimeFixture, DateTimeOpenFixture } from "./date-time";
import { DialogFixture, DialogFullFixture } from "./dialog";
import { DiffCountFixture } from "./diff-count";
import { DropdownMenuFixture } from "./dropdown-menu";
import { DropdownTriggerFixture } from "./dropdown-trigger";
import { ErrorBoundaryDetailsFixture, ErrorBoundaryFixture } from "./error-boundary";
import { ErrorResponseDetailsFixture } from "./error-response-details";
import { FileSearchBusyFixture, FileSearchFixture, FileSearchResultsFixture } from "./file-content-search";
import { fireworksFixtures } from "./fireworks";
import { HelpDialogFixture } from "./help-dialog";
import { HydrationSkeletonFixture } from "./hydration-skeleton";
import { InputFixture } from "./input";
import { JsonTreeFixture } from "./json-tree";
import { LevitatingLogoFixture } from "./levitating-logo";
import { LongErrorTextFixture } from "./long-error-text";
import { MatchHighlightFixture } from "./match-highlight";
import { McpRuntimeStatusBadgeFixture } from "./mcp-runtime-status-badge";
import { MemoryDebugFixture, MemoryDebugRequestsFixture, MemoryDebugStreamingFixture } from "./memory-debug";
import { MobileHeaderFixture } from "./mobile-header";
import { MobileOverlayPanelFixture } from "./mobile-overlay-panel";
import { MobileSheetListFixture } from "./mobile-sheet-list";
import { NumberInputFixture, NumberInputMobileFixture } from "./number-input";
import { OpenChamberLogoFixture } from "./openchamber-logo";
import { HeapSnapshotFixture, StatusDialogEmptyFixture, StatusDialogFixture } from "./opencode-status";
import { OverlayScrollbarFixture } from "./overlay-scrollbar";
import { PauseClockFixture } from "./pause-clock";
import { PlainDiffFallbackFixture } from "./plain-diff-fallback";
import { ProviderLogoFixture } from "./provider-logo";
import { RadioFixture } from "./radio";
import { ResizableSidebarColumnFixture } from "./resizable-sidebar-column";
import { RowTooltipFixture } from "./row-tooltip";
import { ScrollableOverlayFixture } from "./scrollable-overlay";
import { SelectFixture } from "./select";
import { SettingsLegacyFormatNoteFixture } from "./settings-legacy-format-note";
import { SidebarRowMarkTooltipFixture } from "./sidebar-row-mark-tooltip";
import { SkeletonFixture } from "./skeleton";
import { SonnerFixture } from "./sonner";
import { SortableTabsStripFixture } from "./sortable-tabs-strip";
import { SpinnerFixture } from "./spinner";
import { StartupOverlaysFixture } from "./startup-overlays";
import { SubmoduleDiffSummaryFixture } from "./submodule-diff-summary";
import { StatusImageFixture } from "./status-image";
import { SwitchFixture } from "./switch";
import { TextFixture } from "./text";
import { TextareaFixture } from "./textarea";
import { ToolBlockLineFixture } from "./tool-block-line";
import { ToolScrollableSectionFixture } from "./tool-scrollable-section";
import { TooltipFixture } from "./tooltip";
import { UpdateDialogFixture } from "./update-dialog";
import { ConflictDialogFixture } from "./conflict-dialog";
import { ArrowsMergeFixture } from "./arrows-merge";
import { SidebarSearchEmptyStateFixture } from "./sidebar-search-empty-state";
import { conflictDialogStates } from "../../../src/ui/conflict-dialog.states";
import { contributorDestinationDialogFixtures } from "./contributor-destination-dialog";
import { stashDialogFixtures } from "./stash-dialog";

export const fixtures = new Map([
  ...fireworksFixtures,
  ["about-dialog", AboutDialogFixture],
  ["about-logo", AboutLogoFixture],
  ["action-toolbar", ActionToolbarFixture],
  ["attached-overlay-scrollbar", AttachedOverlayScrollbarFixture],
  ["busy-dots", BusyDotsFixture],
  ["button", ButtonFixture],
  ["card", CardFixture],
  ["changed-path-label", ChangedPathLabelFixture],
  ["checkbox", CheckboxFixture],
  ["code-mirror-editor", CodeMirrorEditorFixture],
  ["collapsible", CollapsibleFixture],
  ["column-resize-handle", ColumnResizeHandleFixture],
  ["command", CommandFixture],
  ["command-palette", CommandPaletteFixture],
  ["confirm-dialog", ConfirmDialogFixture],
  ["content-state", ContentStateFixture],
  ["context-menu", ContextMenuFixture],
  ["context-usage-display", ContextUsageDisplayFixture],
  ["date-time", DateTimeFixture],
  ["date-time-open", DateTimeOpenFixture],
  ["dialog", DialogFixture],
  ["dialog-full", DialogFullFixture],
  ["diff-count", DiffCountFixture],
  ["dropdown-menu", DropdownMenuFixture],
  ["dropdown-trigger", DropdownTriggerFixture],
  ["error-boundary", ErrorBoundaryFixture],
  ["error-boundary-details", ErrorBoundaryDetailsFixture],
  ["error-response-details", ErrorResponseDetailsFixture],
  ["file-search", FileSearchFixture],
  ["file-search-busy", FileSearchBusyFixture],
  ["file-search-results", FileSearchResultsFixture],
  ["heap-snapshot", HeapSnapshotFixture],
  ["help-dialog", HelpDialogFixture],
  ["hydration-skeleton", HydrationSkeletonFixture],
  ["input", InputFixture],
  ["json-tree", JsonTreeFixture],
  ["levitating-logo", LevitatingLogoFixture],
  ["long-error-text", LongErrorTextFixture],
  ["match-highlight", MatchHighlightFixture],
  ["mcp-runtime-status-badge", McpRuntimeStatusBadgeFixture],
  ["memory-debug", MemoryDebugFixture],
  ["memory-debug-requests", MemoryDebugRequestsFixture],
  ["memory-debug-streaming", MemoryDebugStreamingFixture],
  ["mobile-header", MobileHeaderFixture],
  ["mobile-overlay-panel", MobileOverlayPanelFixture],
  ["mobile-sheet-list", MobileSheetListFixture],
  ["number-input", NumberInputFixture],
  ["number-input-mobile", NumberInputMobileFixture],
  ["openchamber-logo", OpenChamberLogoFixture],
  ["overlay-scrollbar", OverlayScrollbarFixture],
  ["pause-clock", PauseClockFixture],
  ["plain-diff-fallback", PlainDiffFallbackFixture],
  ["provider-logo", ProviderLogoFixture],
  ["radio", RadioFixture],
  ["resizable-sidebar-column", ResizableSidebarColumnFixture],
  ["row-tooltip", RowTooltipFixture],
  ["scrollable-overlay", ScrollableOverlayFixture],
  ["select", SelectFixture],
  ["settings-legacy-format-note", SettingsLegacyFormatNoteFixture],
  ["sidebar-row-mark-tooltip", SidebarRowMarkTooltipFixture],
  ["skeleton", SkeletonFixture],
  ["sonner", SonnerFixture],
  ["sortable-tabs-strip", SortableTabsStripFixture],
  ["spinner", SpinnerFixture],
  ["startup-overlays", StartupOverlaysFixture],
  ["status-dialog", StatusDialogFixture],
  ["status-dialog-empty", StatusDialogEmptyFixture],
  ["submodule-diff-summary", SubmoduleDiffSummaryFixture],
  ["status-image", StatusImageFixture],
  ["switch", SwitchFixture],
  ["text", TextFixture],
  ["textarea", TextareaFixture],
  ["tool-block-line", ToolBlockLineFixture],
  ["tool-scrollable-section", ToolScrollableSectionFixture],
  ["tooltip", TooltipFixture],
  ["update-dialog", UpdateDialogFixture],
  ["conflict-dialog", ConflictDialogFixture],
  ["arrows-merge", ArrowsMergeFixture],
  ["sidebar-search-empty-state", SidebarSearchEmptyStateFixture],
  ...conflictDialogStates.map(({ id }) => [id, ConflictDialogFixture] as const),
  ...contributorDestinationDialogFixtures,
  ...stashDialogFixtures,
]);
