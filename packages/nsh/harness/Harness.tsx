import { Text, View, host, mount } from "nsh";
import { AboutDialogFailureFixture, AboutDialogFixture } from "./fixtures/about-dialog";
import { AboutLogoFixture } from "./fixtures/about-logo";
import { ActionToolbarFixture } from "./fixtures/action-toolbar";
import { AttachedOverlayScrollbarFixture } from "./fixtures/attached-overlay-scrollbar";
import { BusyDotsFixture } from "./fixtures/busy-dots";
import { ButtonFixture } from "./fixtures/button";
import { CardFixture } from "./fixtures/card";
import { ChangedPathLabelFixture } from "./fixtures/changed-path-label";
import { CheckboxFixture } from "./fixtures/checkbox";
import { CodeMirrorEditorFixture } from "./fixtures/code-mirror-editor";
import { CollapsibleFixture } from "./fixtures/collapsible";
import { ColumnResizeHandleFixture } from "./fixtures/column-resize-handle";
import { CommandFixture } from "./fixtures/command";
import { CommandPaletteFixture } from "./fixtures/command-palette";
import { ComposerFixture } from "./fixtures/composer";
import { ConfirmDialogFixture } from "./fixtures/confirm-dialog";
import { ContentStateFixture } from "./fixtures/content-state";
import { ContextMenuFixture } from "./fixtures/context-menu";
import { ContextUsageDisplayFixture } from "./fixtures/context-usage-display";
import { DateTimeClockFixture, DateTimeFixture, DateTimeOpenFixture } from "./fixtures/date-time";
import { DialogFixture, DialogFullFixture, DialogRtlFixture, DialogSheetFixture } from "./fixtures/dialog";
import { DiffCountFixture } from "./fixtures/diff-count";
import { DropdownMenuFixture, DropdownMenuKeyboardFixture, DropdownMenuLongFixture } from "./fixtures/dropdown-menu";
import { DropdownTriggerFixture } from "./fixtures/dropdown-trigger";
import { ErrorBoundaryDetailsFixture, ErrorBoundaryFixture } from "./fixtures/error-boundary";
import { ErrorResponseDetailsFixture } from "./fixtures/error-response-details";
import { FileContentSearchFixture } from "./fixtures/file-content-search";
import { FireworksTriggerFixture, fireworksFixtures } from "./fixtures/fireworks";
import { HelpDialogFixture } from "./fixtures/help-dialog";
import { HydrationSkeletonFixture } from "./fixtures/hydration-skeleton";
import { I18nFixture } from "./fixtures/i18n";
import { InputFixture } from "./fixtures/input";
import { JsonTreeBehaviorFixture, JsonTreeFixture } from "./fixtures/json-tree";
import { KeepAliveFixture } from "./fixtures/keep-alive";
import { LevitatingLogoFixture, LevitatingLogoMotionFixture } from "./fixtures/levitating-logo";
import { LongErrorTextFixture } from "./fixtures/long-error-text";
import { MatchHighlightFixture } from "./fixtures/match-highlight";
import { McpRuntimeStatusBadgeFixture } from "./fixtures/mcp-runtime-status-badge";
import { MemoryDebugCopyFailsFixture, MemoryDebugFixture, MemoryDebugRequestsFixture, MemoryDebugStreamingFixture } from "./fixtures/memory-debug";
import { MobileHeaderFixture } from "./fixtures/mobile-header";
import { MobileOverlayPanelFixture } from "./fixtures/mobile-overlay-panel";
import { MobileSheetListFixture } from "./fixtures/mobile-sheet-list";
import { NumberInputBehaviorFixture, NumberInputFixture, NumberInputMobileFixture } from "./fixtures/number-input";
import { OpenChamberLogoFixture } from "./fixtures/openchamber-logo";
import { HeapSnapshotFixture, HeapSnapshotLocalFixture, StatusDialogEmptyFixture, StatusDialogFixture } from "./fixtures/opencode-status";
import { OverlayScrollbarFixture, OverlayScrollbarLiveFixture } from "./fixtures/overlay-scrollbar";
import { PauseClockFixture } from "./fixtures/pause-clock";
import { PlainDiffFallbackFixture } from "./fixtures/plain-diff-fallback";
import { ProviderLogoFixture } from "./fixtures/provider-logo";
import { RadioFixture } from "./fixtures/radio";
import { ResizableSidebarColumnFixture } from "./fixtures/resizable-sidebar-column";
import { RowTooltipFixture } from "./fixtures/row-tooltip";
import { ChatFixture, SettingsFixture } from "./fixtures/screens";
import { ScrollableOverlayFixture } from "./fixtures/scrollable-overlay";
import { SelectFixture } from "./fixtures/select";
import { SelectionFixture } from "./fixtures/selection";
import { SettingsLegacyFormatNoteFixture } from "./fixtures/settings-legacy-format-note";
import { SidebarRowMarkTooltipFixture } from "./fixtures/sidebar-row-mark-tooltip";
import { SkeletonFixture } from "./fixtures/skeleton";
import { SonnerFixture } from "./fixtures/sonner";
import { SortableTabsStripFixture } from "./fixtures/sortable-tabs-strip";
import { SpinnerFixture } from "./fixtures/spinner";
import { StartupOverlaysFixture } from "./fixtures/startup-overlays";
import { SubmoduleDiffSummaryFixture } from "./fixtures/submodule-diff-summary";
import { StatusImageFixture } from "./fixtures/status-image";
import { SwitchFixture } from "./fixtures/switch";
import { TextFixture } from "./fixtures/text";
import { TextareaFixture } from "./fixtures/textarea";
import { ToolBlockLineFixture } from "./fixtures/tool-block-line";
import { ToolScrollableSectionFixture } from "./fixtures/tool-scrollable-section";
import { TooltipFixture } from "./fixtures/tooltip";
import { UpdateDialogFixture } from "./fixtures/update-dialog";
import { SidebarSearchEmptyStateFixture } from "./fixtures/sidebar-search-empty-state";
import { OpenChamberBadgeFixture } from "./fixtures/account-badges";
import { WaitingReceivedPagesBadgeFixture } from "./fixtures/waiting-received-pages-badge";
import { SessionsTabTitleFixture } from "./fixtures/sessions-tab-title";
import { ArrowsMergeFixture } from "./fixtures/arrows-merge";
import { FusionIconFixture } from "./fixtures/fusion-icon";
import { McpIconFixture } from "./fixtures/mcp-icon";
import { StopIconFixture } from "./fixtures/stop-icon";
import { MinDurationShineTextFixture } from "./fixtures/min-duration-shine-text";
import { SectionFixture } from "./fixtures/usage-stats-section";
import { AccountWindowNoticeFixture } from "./fixtures/account-window-notice";
import { ChatQuoteBodyFixture } from "./fixtures/chat-quote-body";
import { WorkflowAgentPlaceFixture } from "./fixtures/workflow-agent-place";
import { AutocompleteLoadingRowFixture } from "./fixtures/autocomplete-row-parts";
import { SessionMenuItemHintFixture } from "./fixtures/session-menu-item-hint";
import { ArtifactMetaBarFixture } from "./fixtures/artifact-meta-bar";
import { DeclinePageButtonFixture } from "./fixtures/decline-page-button";
import { SpacePreparingFixture } from "./fixtures/space-preparing";
import { DiffViewIconFixture } from "./fixtures/diff-icon";
import { UnreviewedFilesToggleFixture } from "./fixtures/unreviewed-files-toggle";

const fixtures = new Map([
  ["account-badges", OpenChamberBadgeFixture],
  ["account-window-notice", AccountWindowNoticeFixture],
  ["arrows-merge", ArrowsMergeFixture],
  ["artifact-meta-bar", ArtifactMetaBarFixture],
  ["autocomplete-row-parts", AutocompleteLoadingRowFixture],
  ["chat-quote-body", ChatQuoteBodyFixture],
  ["decline-page-button", DeclinePageButtonFixture],
  ["diff-icon", DiffViewIconFixture],
  ["fusion-icon", FusionIconFixture],
  ["mcp-icon", McpIconFixture],
  ["min-duration-shine-text", MinDurationShineTextFixture],
  ["session-menu-item-hint", SessionMenuItemHintFixture],
  ["sessions-tab-title", SessionsTabTitleFixture],
  ["sidebar-search-empty-state", SidebarSearchEmptyStateFixture],
  ["space-preparing", SpacePreparingFixture],
  ["stop-icon", StopIconFixture],
  ["unreviewed-files-toggle", UnreviewedFilesToggleFixture],
  ["usage-stats-section", SectionFixture],
  ["waiting-received-pages-badge", WaitingReceivedPagesBadgeFixture],
  ["workflow-agent-place", WorkflowAgentPlaceFixture],
  ...fireworksFixtures,
  ["about-dialog", AboutDialogFixture],
  ["about-dialog-unavailable", AboutDialogFailureFixture],
  ["about-logo", AboutLogoFixture],
  ["action-toolbar", ActionToolbarFixture],
  ["attached-overlay-scrollbar", AttachedOverlayScrollbarFixture],
  ["busy-dots", BusyDotsFixture],
  ["button", ButtonFixture],
  ["card", CardFixture],
  ["changed-path-label", ChangedPathLabelFixture],
  ["chat", ChatFixture],
  ["checkbox", CheckboxFixture],
  ["code-mirror-editor", CodeMirrorEditorFixture],
  ["collapsible", CollapsibleFixture],
  ["column-resize-handle", ColumnResizeHandleFixture],
  ["command", CommandFixture],
  ["command-palette", CommandPaletteFixture],
  ["composer", ComposerFixture],
  ["confirm-dialog", ConfirmDialogFixture],
  ["content-state", ContentStateFixture],
  ["context-menu", ContextMenuFixture],
  ["context-usage-display", ContextUsageDisplayFixture],
  ["date-time", DateTimeFixture],
  ["date-time-clock", DateTimeClockFixture],
  ["date-time-open", DateTimeOpenFixture],
  ["dialog", DialogFixture],
  ["dialog-full", DialogFullFixture],
  ["dialog-rtl", DialogRtlFixture],
  ["dialog-sheet", DialogSheetFixture],
  ["diff-count", DiffCountFixture],
  ["dropdown-menu", DropdownMenuFixture],
  ["dropdown-menu-keyboard", DropdownMenuKeyboardFixture],
  ["dropdown-menu-long", DropdownMenuLongFixture],
  ["dropdown-trigger", DropdownTriggerFixture],
  ["error-boundary", ErrorBoundaryFixture],
  ["error-boundary-details", ErrorBoundaryDetailsFixture],
  ["error-response-details", ErrorResponseDetailsFixture],
  ["file-search", FileContentSearchFixture],
  ["file-search-busy", FileContentSearchFixture],
  ["file-search-results", FileContentSearchFixture],
  ["fireworks-trigger", FireworksTriggerFixture],
  ["heap-snapshot", HeapSnapshotFixture],
  ["heap-snapshot-local", HeapSnapshotLocalFixture],
  ["help-dialog", HelpDialogFixture],
  ["hydration-skeleton", HydrationSkeletonFixture],
  ["i18n", I18nFixture],
  ["input", InputFixture],
  ["json-tree", JsonTreeFixture],
  ["json-tree-behavior", JsonTreeBehaviorFixture],
  ["keep-alive", KeepAliveFixture],
  ["levitating-logo", LevitatingLogoFixture],
  ["levitating-logo-motion", LevitatingLogoMotionFixture],
  ["long-error-text", LongErrorTextFixture],
  ["match-highlight", MatchHighlightFixture],
  ["mcp-runtime-status-badge", McpRuntimeStatusBadgeFixture],
  ["memory-debug", MemoryDebugFixture],
  ["memory-debug-copy-fails", MemoryDebugCopyFailsFixture],
  ["memory-debug-requests", MemoryDebugRequestsFixture],
  ["memory-debug-streaming", MemoryDebugStreamingFixture],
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
  ["plain-diff-fallback", PlainDiffFallbackFixture],
  ["provider-logo", ProviderLogoFixture],
  ["radio", RadioFixture],
  ["resizable-sidebar-column", ResizableSidebarColumnFixture],
  ["row-tooltip", RowTooltipFixture],
  ["scrollable-overlay", ScrollableOverlayFixture],
  ["select", SelectFixture],
  ["selection", SelectionFixture],
  ["settings", SettingsFixture],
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
