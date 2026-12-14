import { ChatRenderFixture } from "./chat-render";
import { ActivityChartFixture } from "./activity-chart";
import { DiffDataFixture } from "./diff-data";
import { ModelControlsFixture } from "./model-controls";
import { MultiFileDiffEntryFixture } from "./multi-file-diff-entry";
import { NestedRepositoryChangesFixture } from "./nested-repository-changes";
import { NoteEditorFixture } from "./note-editor";
import { NotesSectionFixture } from "./notes-section";
import { ThemeImportButtonFixture } from "./theme-import-button";
import { WorkingChangeRowFixture } from "./working-change-row";
import { notesSectionStates } from "../../../src/ui/notes-section.states";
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
import { SidebarSearchEmptyStateFixture } from "./sidebar-search-empty-state";
import { OpenChamberBadgeFixture } from "./account-badges";
import { WaitingReceivedPagesBadgeFixture } from "./waiting-received-pages-badge";
import { SessionsTabTitleFixture } from "./sessions-tab-title";
import { ArrowsMergeFixture } from "./arrows-merge";
import { FusionIconFixture } from "./fusion-icon";
import { McpIconFixture } from "./mcp-icon";
import { StopIconFixture } from "./stop-icon";
import { MinDurationShineTextFixture } from "./min-duration-shine-text";
import { SectionFixture } from "./usage-stats-section";
import { AccountWindowNoticeFixture } from "./account-window-notice";
import { ChatQuoteBodyFixture } from "./chat-quote-body";
import { WorkflowAgentPlaceFixture } from "./workflow-agent-place";
import { AutocompleteLoadingRowFixture } from "./autocomplete-row-parts";
import { SessionMenuItemHintFixture } from "./session-menu-item-hint";
import { ArtifactMetaBarFixture } from "./artifact-meta-bar";
import { DeclinePageButtonFixture } from "./decline-page-button";
import { SpacePreparingFixture } from "./space-preparing";
import { DiffViewIconFixture } from "./diff-icon";
import { UnreviewedFilesToggleFixture } from "./unreviewed-files-toggle";
import { CommitComparisonSelectorFixture, commitComparisonSelectorFixtures } from "./commit-comparison-selector";
import { BranchIntegrationSectionFixture, branchIntegrationSectionOverlayFixtures } from "./branch-integration-section";
import { BranchComparisonSelectorFixture } from "./branch-comparison-selector";
import { IntegrateCommitsSectionFixture } from "./integrate-commits-section";
import { BranchSelectorFixture } from "./git-branch-selector";
import { IntegrateConflictCardFixture } from "./integrate-conflict-card";
import { CommitActionsDropdownFixture } from "./commit-list-panel";
import { CheckRunListFixture } from "./check-run-list";
import { SyncActionsFixture } from "./sync-actions";
import { HunkActionsFixture } from "./hunk-actions";
import { useCommitActionsStates } from "../../../src/ui/use-commit-actions.states";
import { UseCommitActionsFixture } from "./use-commit-actions";
import { NestedRepoPickerFixture } from "./nested-repo-picker";
import { ConflictDialogFixture } from "./conflict-dialog";
import { conflictDialogStates } from "../../../src/ui/conflict-dialog.states";
import { InitializeGitButtonFixture } from "./initialize-git-button";
import { GitRepositoryUnreadableStateFixture } from "./git-repository-unreadable-state";
import { GitDrillHeaderFixture } from "./git-drill-header";
import { DirtyBranchSwitchDialogFixture } from "./dirty-branch-switch-dialog";
import { CommitInputFixture } from "./commit-input";
import { WorktreeBranchDisplayFixture } from "./worktree-branch-display";
import { StashesDialogFixture } from "./stashes-dialog";
import { stashesDialogStates } from "../../../src/ui/stashes-dialog.states";
import { InProgressOperationBannerFixture } from "./in-progress-operation-banner";
import { GitOperationStatusFixture } from "./git-operation-status";
import { contributorDestinationDialogFixtures } from "./contributor-destination-dialog";
import { ChangesGroupHeaderFixture } from "./changes-group-header";
import { ReviewPushFieldsFixture } from "./review-push-fields";
import { GitEmptyStateFixture } from "./git-empty-state";
import { ChangeRequestDiffUnavailableFixture } from "./change-request-diff-unavailable";
import { AIHighlightsBoxFixture } from "./ai-highlights-box";
import { stashDialogFixtures } from "./stash-dialog";
import { GitSidebarColumnFixture } from "./git-sidebar-column";
import { McpPageFixture } from "./mcp-page";
import { ScheduledTasksDialogFixture, ScheduledTasksDialogNoScopesFixture, ScheduledTasksDialogTranslatedFixture } from "./scheduled-tasks-dialog";
import { SpacePlacesSettingsFixture, spacePlacesSettingsFixtures } from "./space-places-settings";
import { MobileSwipeActionsRowFixture, mobileSessionSwipeFixtures } from "./mobile-session-swipe";
import { SessionMenuSlotsFixture } from "./session-menu-slots";
import { PlainTextLineDirectionFixture } from "./plain-text-line-direction";
import { FileDiscardDialogFixture, fileDiscardDialogStateFixtures } from "./render-file-discard-dialog";
import { RenderMarkdownForExportFixture } from "./render-markdown-for-export";

export const fixtures = new Map([
  ["commit-comparison-selector", CommitComparisonSelectorFixture],
  ...commitComparisonSelectorFixtures,
  ["branch-integration-section", BranchIntegrationSectionFixture],
  ...branchIntegrationSectionOverlayFixtures,
  ["branch-comparison-selector", BranchComparisonSelectorFixture],
  ["integrate-commits-section", IntegrateCommitsSectionFixture],
  ["git-branch-selector", BranchSelectorFixture],
  ["integrate-conflict-card", IntegrateConflictCardFixture],
  ["commit-list-panel", CommitActionsDropdownFixture],
  ["check-run-list", CheckRunListFixture],
  ["sync-actions", SyncActionsFixture],
  ["hunk-actions", HunkActionsFixture],
  ["use-commit-actions", UseCommitActionsFixture],
  ...useCommitActionsStates.map(({ id }) => [id, UseCommitActionsFixture] as const),
  ["nested-repo-picker", NestedRepoPickerFixture],
  ["conflict-dialog", ConflictDialogFixture],
  ...conflictDialogStates.map(({ id }) => [id, ConflictDialogFixture] as const),
  ["initialize-git-button", InitializeGitButtonFixture],
  ["git-repository-unreadable-state", GitRepositoryUnreadableStateFixture],
  ["git-drill-header", GitDrillHeaderFixture],
  ["dirty-branch-switch-dialog", DirtyBranchSwitchDialogFixture],
  ["commit-input", CommitInputFixture],
  ["worktree-branch-display", WorktreeBranchDisplayFixture],
  ["stashes-dialog", StashesDialogFixture],
  ...stashesDialogStates.map(({ id }) => [id, StashesDialogFixture] as const),
  ["in-progress-operation-banner", InProgressOperationBannerFixture],
  ["git-operation-status", GitOperationStatusFixture],
  ...contributorDestinationDialogFixtures,
  ["changes-group-header", ChangesGroupHeaderFixture],
  ["review-push-fields", ReviewPushFieldsFixture],
  ["git-empty-state", GitEmptyStateFixture],
  ["change-request-diff-unavailable", ChangeRequestDiffUnavailableFixture],
  ["ai-highlights-box", AIHighlightsBoxFixture],
  ...stashDialogFixtures,
  ["git-sidebar-column", GitSidebarColumnFixture],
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
  ["chat-render", ChatRenderFixture],
  ["activity-chart", ActivityChartFixture],
  ["diff-data", DiffDataFixture],
  ["model-controls", ModelControlsFixture],
  ["multi-file-diff-entry", MultiFileDiffEntryFixture],
  ["nested-repository-changes", NestedRepositoryChangesFixture],
  ["note-editor", NoteEditorFixture],
  ...notesSectionStates.map(({ id }) => [id, NotesSectionFixture] as const),
  ["theme-import-button", ThemeImportButtonFixture],
  ["working-change-row", WorkingChangeRowFixture],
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
  ["mcp-page", McpPageFixture],
  ["space-places-settings", SpacePlacesSettingsFixture],
  ["mobile-session-swipe", MobileSwipeActionsRowFixture],
  ["session-menu-slots", SessionMenuSlotsFixture],
  ["plain-text-line-direction", PlainTextLineDirectionFixture],
  ["render-file-discard-dialog", FileDiscardDialogFixture],
  ["render-markdown-for-export", RenderMarkdownForExportFixture],
  ...fileDiscardDialogStateFixtures,
  ...mobileSessionSwipeFixtures,
  ...spacePlacesSettingsFixtures,
]);
