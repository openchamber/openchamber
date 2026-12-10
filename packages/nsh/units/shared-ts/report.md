2597 modules: 646 passed, 45 failed, 1906 reclassified. 1976 test files, 910 ran in QuickJS. Bun 347.2 s, nsh test 43.2 s, types 12.7 s.

| Module | Verdict | Cases | `@/` | Reason |
|---|---|---:|---|---|
| `components/chat/composer/input/createComposerSubmitErrorMessage.ts` | passed | 9 |  |  |
| `components/chat/engine/placeChildren.ts` | reclassified | 11 |  | runs the same in QuickJS (11 cases), but it uses what only a browser has (no-DOM type check: TS2812: Property 'firstChild' does not exist on type 'HTMLElement'. Try changing the 'lib' compiler option to include 'dom'.) |
| `components/chat/engine/rowHeightMemory.ts` | passed | 9 |  |  |
| `components/chat/engine/transcriptAnchor.ts` | passed | 6 |  |  |
| `components/chat/engine/transcriptWindow.ts` | passed | 3 |  |  |
| `components/chat/lib/scroll/scrollGaps.ts` | passed | 1 |  |  |
| `components/chat/lib/scroll/timelineScrollAnchoring.ts` | passed | 5 |  |  |
| `components/chat/lib/turns/activityRows.ts` | passed | 10 |  |  |
| `components/chat/lib/turns/applyRetryOverlay.ts` | passed | 26 |  |  |
| `components/chat/lib/turns/earlierAssistantText.ts` | passed | 3 | yes |  |
| `components/chat/lib/turns/projectTurnActivity.ts` | passed | 11 | yes |  |
| `components/chat/lib/turns/projectTurnIndexes.ts` | passed | 6 | yes |  |
| `components/chat/lib/turns/waitingTurns.ts` | passed | 13 | yes |  |
| `components/chat/message/body/changedFileChip.ts` | passed | 13 |  |  |
| `components/chat/message/body/messageBodyStyles.ts` | passed | 1 |  |  |
| `components/chat/message/body/userBubbleLinkStyle.ts` | passed | 1 |  |  |
| `components/chat/message/expandedToolsCache.ts` | passed | 6 |  |  |
| `components/chat/message/imagePreviewLayout.ts` | passed | 5 |  |  |
| `components/chat/message/messageRole.ts` | passed | 12 |  |  |
| `components/chat/message/pageQuoteBridge.ts` | passed | 5 |  |  |
| `components/chat/message/parts/assistantTextVisibility.ts` | passed | 4 | yes |  |
| `components/chat/message/parts/backgroundSubagentPart.ts` | passed | 4 |  |  |
| `components/chat/message/parts/generatedImageDestination.ts` | passed | 2 |  |  |
| `components/chat/message/parts/generatedJsonResult.ts` | passed | 3 |  |  |
| `components/chat/message/parts/reasoningPresentation.ts` | passed | 1 | yes |  |
| `components/chat/message/parts/taskSessionIdParser.ts` | passed | 15 |  |  |
| `components/chat/message/parts/toolRow/shellCommandPreview.ts` | passed | 8 | yes |  |
| `components/chat/message/parts/toolRow/toolPaths.ts` | passed | 26 |  |  |
| `components/chat/message/renderCompare.ts` | passed | 12 | yes |  |
| `components/chat/message/replyProse.ts` | reclassified | 5 |  | runs the same in QuickJS (5 cases), but it uses what only a browser has (no-DOM type check: TS2812: Property 'querySelectorAll' does not exist on type 'HTMLElement'. Try changing the 'lib' compiler option to include 'dom'.) |
| `components/chat/message/selectionMenuPosition.ts` | passed | 13 |  |  |
| `components/chat/message/shellCommandOf.ts` | passed | 10 |  |  |
| `components/chat/message/steerOutlinePath.ts` | passed | 11 |  |  |
| `components/chat/sessionErrorNoticeState.ts` | passed | 11 |  |  |
| `components/icon/directionalIcons.ts` | passed | 3 |  |  |
| `components/ui/busyDotPhase.ts` | passed | 6 |  |  |
| `lib/markdownText.ts` | passed | 11 |  |  |
| `lib/messages/terminalContext.ts` | passed | 3 |  |  |
| `lib/opencode/background-result.ts` | passed | 17 |  |  |
| `sync/session-error-log.ts` | passed | 6 |  |  |
| `components/chat/work-status/contextUsage.ts` | passed | 16 | yes |  |
| `components/chat/work-status/draftKnowledge.ts` | passed | 2 |  |  |
| `components/chat/work-status/limitResetPlacement.ts` | passed | 2 |  |  |
| `components/chat/work-status/prChecks.ts` | passed | 10 |  |  |
| `components/chat/work-status/prRowTarget.ts` | passed | 13 |  |  |
| `components/chat/work-status/sessionCostLevel.ts` | passed | 16 |  |  |
| `components/chat/work-status/subagentCost.ts` | passed | 6 |  |  |
| `components/chat/work-status/usageHeadline.ts` | passed | 23 | yes |  |
| `components/chat/work-status/usageValueTone.ts` | passed | 2 |  |  |
| `components/layout/headerIconButtonClass.ts` | passed | 2 |  |  |
| `components/layout/sessionTabReveal.ts` | passed | 6 |  |  |
| `sync/session-cost-tree.ts` | passed | 19 |  |  |
| `components/layout/fileTreeDragClick.ts` | passed | 10 |  |  |
| `components/layout/fileTreeRows.ts` | passed | 6 |  |  |
| `components/session/sidebar/list/registeredContextDirectories.ts` | passed | 10 |  |  |
| `components/session/sidebar/pages/sidebarPageOrder.ts` | passed | 5 |  |  |
| `components/session/sidebar/prStatusLabel.ts` | passed | 43 | yes |  |
| `components/session/sidebar/projects/archiveAllSessions.ts` | passed | 5 |  |  |
| `components/session/sidebar/projects/pinnedZoneHeader.ts` | reclassified | 5 |  | runs the same in QuickJS (5 cases), but it uses what only a browser has (no-DOM type check: TS2812: Property 'querySelector' does not exist on type 'HTMLElement'. Try changing the 'lib' compiler option to include 'dom'.) |
| `components/session/sidebar/projects/sectionDrag.ts` | passed | 3 |  |  |
| `components/session/sidebar/projects/sessionProjectActionContext.ts` | passed | 3 |  |  |
| `components/session/sidebar/projects/sessionProjectRender.ts` | passed | 21 |  |  |
| `components/session/sidebar/projects/zoneHeaderHosts.ts` | reclassified | 5 |  | runs the same in QuickJS (5 cases), but it uses what only a browser has (no-DOM type check: TS2812: Property 'querySelectorAll' does not exist on type 'Element'. Try changing the 'lib' compiler option to include 'dom'.) |
| `components/session/sidebar/recent/activitySections.ts` | passed | 2 |  |  |
| `components/session/sidebar/sessionSidebarActivityLabels.ts` | passed | 6 |  |  |
| `components/session/sidebar/sessionSidebarDisclosure.ts` | passed | 10 |  |  |
| `components/session/sidebar/sessionSidebarEntries.ts` | passed | 24 |  |  |
| `components/session/sidebar/sessionSidebarZoneRuns.ts` | passed | 8 |  |  |
| `components/session/sidebar/sessions/rowPlace.ts` | passed | 6 |  |  |
| `components/session/sidebar/sessions/sessionPrSummaries.ts` | passed | 15 | yes |  |
| `components/session/sidebar/sessions/sessionRowActionEvents.ts` | passed | 2 |  |  |
| `components/session/sidebar/sessions/sessionTreeGeometry.ts` | passed | 5 | yes |  |
| `components/session/sidebar/test-utils/testDom.ts` | passed | 4 |  |  |
| `components/session/sidebar/worktreeDiscoveryForce.ts` | passed | 7 |  |  |
| `components/session/sidebar/worktreeIndex.ts` | passed | 6 | yes |  |
| `lib/sidebarRetainedSessions.ts` | passed | 5 |  |  |
| `sync/session-action-failures.ts` | passed | 2 |  |  |
| `lib/permissionSafetyHold.ts` | passed | 2 |  |  |
| `lib/permissions/editModeColors.ts` | passed | 5 |  |  |
| `sync/permission-toast.ts` | passed | 2 | yes |  |
| `components/chat/column/chatScrollStyle.ts` | passed | 1 |  |  |
| `components/chat/composer/editor/documentEdits.ts` | passed | 9 |  |  |
| `components/chat/composer/editor/heightLimit.ts` | passed | 9 |  |  |
| `components/chat/composer/editor/viewStore.ts` | passed | 2 |  |  |
| `components/chat/composer/input/composerInputLimits.ts` | passed | 1 |  |  |
| `components/chat/composer/keyboardPolicy.ts` | passed | 58 |  |  |
| `components/chat/composer/language/mentions.ts` | passed | 38 |  |  |
| `components/chat/composer/language/paths.ts` | passed | 17 |  |  |
| `components/chat/composer/language/prefixTokens.ts` | passed | 32 |  |  |
| `components/chat/composer/largeTextPasteOffer.ts` | passed | 6 |  |  |
| `components/chat/composer/state/composerInsetReaders.ts` | reclassified | 7 |  | runs the same in QuickJS (7 cases), but it uses what only a browser has (no-DOM type check: TS2812: Property 'style' does not exist on type 'HTMLElement'. Try changing the 'lib' compiler option to include 'dom'.) |
| `components/chat/composer/state/composerTailInset.ts` | passed | 6 |  |  |
| `components/chat/composer/state/mentionCompletion.ts` | passed | 10 |  |  |
| `components/chat/composer/submit/forkCommand.ts` | passed | 5 |  |  |
| `components/chat/composer/submit/guestCommands.ts` | passed | 3 |  |  |
| `components/chat/composer/submit/slashCommands.ts` | passed | 25 |  |  |
| `components/chat/composer/text.ts` | passed | 100 |  |  |
| `components/chat/composer/ui/contextRowFold.ts` | passed | 5 |  |  |
| `components/chat/composerHighlight.ts` | passed | 56 |  |  |
| `components/chat/draftStarterFit.ts` | passed | 9 |  |  |
| `components/chat/fileMentionAutocompleteState.ts` | passed | 5 |  |  |
| `components/chat/fileMentionResults.ts` | passed | 11 | yes |  |
| `components/chat/formCardState.ts` | passed | 19 |  |  |
| `components/chat/formSerializers.ts` | passed | 5 |  |  |
| `components/chat/formTextareaSizing.ts` | passed | 1 |  |  |
| `components/chat/lib/holdPendingSynthetic.ts` | passed | 4 |  |  |
| `components/chat/lib/streamTextCommit.ts` | passed | 12 | yes |  |
| `components/chat/machinePlaceLabel.ts` | passed | 7 |  |  |
| `components/chat/markdown/codeBlockHtml.ts` | passed | 16 |  |  |
| `components/chat/markdown/highlightResultCache.ts` | passed | 4 |  |  |
| `components/chat/markdown/markdownAlertPresentation.ts` | passed | 2 |  |  |
| `components/chat/markdown/markdownSyntaxVars.ts` | passed | 24 | yes |  |
| `components/chat/markdown/markdownVideo.ts` | passed | 40 |  |  |
| `components/chat/markdown/rehypeTextDirection.ts` | passed | 18 | yes |  |
| `components/chat/markdown/remarkAlerts.ts` | passed | 28 |  |  |
| `components/chat/markdown/remarkDisclosures.ts` | passed | 17 |  |  |
| `components/chat/markdown/remarkMathCompatibility.ts` | passed | 20 |  |  |
| `components/chat/markdown/selectionRange.ts` | reclassified | 0 |  | no runnable test: components/chat/markdown/selectionRange.test.ts: graph: imports happy-dom |
| `components/chat/mobileControlsUtils.ts` | passed | 7 | yes |  |
| `components/chat/quoteNavigation.ts` | passed | 2 |  |  |
| `components/chat/revertedMessageDockState.ts` | passed | 4 | yes |  |
| `components/chat/sharePages/received/status.ts` | passed | 11 |  |  |
| `components/chat/timeline/emptyCollections.ts` | passed | 1 |  |  |
| `components/chat/timeline/liveTailStore.ts` | passed | 4 |  |  |
| `components/chat/timeline/messageRole.ts` | passed | 7 |  |  |
| `components/chat/timelineRevealGate.ts` | passed | 11 |  |  |
| `components/chat/todoStatus.ts` | passed | 4 |  |  |
| `components/chat/uiBlocks/axisTicks.ts` | passed | 5 |  |  |
| `components/chat/uiBlocks/danglingCall.ts` | passed | 111 |  |  |
| `components/chat/uiBlocks/strayQuote.ts` | passed | 101 |  |  |
| `components/chat/waitPresentation.ts` | passed | 4 |  |  |
| `lib/contextWindow/ownerComposer.ts` | passed | 5 |  |  |
| `lib/draftStarters.ts` | passed | 26 |  |  |
| `lib/guests/attach-text.ts` | passed | 3 |  |  |
| `lib/messageFreshness.ts` | passed | 6 |  |  |
| `lib/messages/agentMentions.ts` | passed | 18 |  |  |
| `lib/messages/latestReply.ts` | passed | 8 |  |  |
| `lib/messages/queuedMessagePreview.ts` | passed | 4 |  |  |
| `lib/messages/userModelChoice.ts` | passed | 11 |  |  |
| `lib/modelMetadata.ts` | passed | 9 |  |  |
| `lib/modelRefs.ts` | passed | 4 | yes |  |
| `lib/opencode/location-errors.ts` | passed | 6 |  |  |
| `lib/received-pages/answerLimits.ts` | passed | 1 |  |  |
| `lib/received-pages/phoneIds.ts` | passed | 9 |  |  |
| `lib/shiki/languageRelatives.ts` | passed | 3 |  |  |
| `lib/skillMentionInstruction.ts` | passed | 4 |  |  |
| `lib/theme/syntax.ts` | passed | 5 |  |  |
| `lib/userSendAnimation.ts` | passed | 5 |  |  |
| `lib/workflows/resultModel.ts` | passed | 10 |  |  |
| `lib/worktrees/pendingDraftWorktree.ts` | passed | 12 |  |  |
| `stores/types/sessionTypes.ts` | passed | 4 |  |  |
| `sync/eviction.ts` | passed | 15 |  |  |
| `sync/message-ordering.ts` | passed | 7 |  |  |
| `sync/scoped-blocking-requests.ts` | passed | 3 |  |  |
| `sync/unanswered-prompt.ts` | passed | 3 |  |  |
| `components/sections/account/accountFailure.ts` | passed | 7 |  |  |
| `components/sections/account/machineConnectProblem.ts` | passed | 8 |  |  |
| `components/sections/account/storage/keysProblem.ts` | passed | 9 |  |  |
| `components/sections/agents/agentFormBaseline.ts` | passed | 13 |  |  |
| `components/sections/agents/agentPermissionModel.ts` | passed | 22 |  |  |
| `components/sections/behavior/behaviorPrompt.ts` | passed | 5 |  |  |
| `components/sections/extensions/extensionToasts.ts` | passed | 30 |  |  |
| `components/sections/integrations/trackerSettingsCopy.ts` | passed | 6 |  |  |
| `components/sections/machines/machine-rows.ts` | passed | 6 |  |  |
| `components/sections/machines/satellite-readiness.ts` | passed | 2 |  |  |
| `components/sections/mcp/mcpDraft.ts` | passed | 20 |  |  |
| `components/sections/mcp/mcpOAuthIntegration.ts` | passed | 3 |  |  |
| `components/sections/mcp/parseShellCommand.ts` | passed | 15 |  |  |
| `components/sections/openchamber/doneHintSwitch.ts` | passed | 3 |  |  |
| `components/sections/openchamber/spacePlacesDisk.ts` | passed | 3 |  |  |
| `components/sections/plugins/pluginDisplayName.ts` | passed | 4 |  |  |
| `components/sections/projects/projectSetupModel.ts` | passed | 13 | yes |  |
| `components/sections/providers/custom-provider-package.ts` | passed | 9 |  |  |
| `components/sections/providers/model-capabilities.ts` | passed | 11 |  |  |
| `components/sections/providers/model-numbers.ts` | passed | 35 |  |  |
| `components/sections/skills/catalog/skillCatalogUrl.ts` | passed | 4 |  |  |
| `components/sections/skills/skillLocations.ts` | passed | 24 |  |  |
| `lib/account/planMerge.ts` | passed | 11 |  |  |
| `lib/account/safetyLink.ts` | passed | 2 |  |  |
| `lib/account/syncKinds.ts` | passed | 5 |  |  |
| `lib/codemirror/vimMappings.ts` | passed | 3 |  |  |
| `lib/guests/request-failure.ts` | passed | 4 |  |  |
| `lib/guests/session-event-labels.ts` | passed | 2 |  |  |
| `lib/inputHistoryScope.ts` | passed | 6 |  |  |
| `lib/modelIdentifier.ts` | passed | 31 |  |  |
| `lib/opencode/providerDisplayName.ts` | passed | 5 |  |  |
| `lib/settings/search-chat-activity.ts` | passed | 2 |  |  |
| `lib/settings/search-chat-sending.ts` | passed | 2 |  |  |
| `lib/settings/search-classification.ts` | passed | 2 |  |  |
| `lib/settings/search-general-environment.ts` | passed | 2 |  |  |
| `lib/settings/search-panel-sides.ts` | passed | 2 |  |  |
| `lib/settings/search-project-data.ts` | passed | 2 |  |  |
| `lib/settings/search-remote-machines.ts` | passed | 2 |  |  |
| `lib/settings/search-session-limits.ts` | passed | 4 |  |  |
| `lib/settings/search-sidebar-sessions.ts` | passed | 2 |  |  |
| `lib/settings/search-skills.ts` | passed | 2 |  |  |
| `lib/theme/themes/prColors.ts` | passed | 6 |  |  |
| `lib/theme/vscode/adapt.ts` | passed | 8 |  |  |
| `sync/server-connect.ts` | passed | 5 |  |  |
| `sync/stream-gap.ts` | passed | 3 |  |  |
| `components/sourceControl/providerIconSprite.ts` | passed | 14 | yes |  |
| `components/views/diffFind/findDiffBatch.ts` | passed | 4 |  |  |
| `components/views/diffPatchUtils.ts` | passed | 3 |  |  |
| `components/views/diffScrollAnchor.ts` | passed | 3 |  |  |
| `components/views/diffView/diffContextLines.ts` | passed | 1 |  |  |
| `components/views/git/baseBranch.ts` | passed | 24 |  |  |
| `components/views/git/branchName.ts` | passed | 16 |  |  |
| `components/views/git/changeStatus.ts` | passed | 14 |  |  |
| `components/views/git/dirtySwitchPushTarget.ts` | passed | 4 |  |  |
| `components/views/git/gitIndexMutationQueue.ts` | passed | 4 |  |  |
| `components/views/git/gitInitialization.ts` | passed | 3 |  |  |
| `components/views/git/gitPanelHeaderFit.ts` | passed | 1 |  |  |
| `components/views/git/gitRequestErrorMessage.ts` | passed | 2 | yes |  |
| `components/views/git/pullRequestSelection.ts` | passed | 7 |  |  |
| `components/views/git/sourceControlMutationOutcome.ts` | passed | 4 |  |  |
| `components/views/git/workingChangeGroups.ts` | passed | 11 |  |  |
| `components/views/git/workingCommentOrigins.ts` | passed | 1 |  |  |
| `components/views/git/workingEntry.ts` | passed | 5 |  |  |
| `components/views/gitViewSnapshots.ts` | passed | 7 |  |  |
| `components/views/pierreDiff/contentCacheKey.ts` | passed | 7 |  |  |
| `components/views/pierreDiff/css.ts` | passed | 3 | yes |  |
| `components/views/pierreDiff/diffSelection.ts` | passed | 20 | yes |  |
| `components/views/walkthrough/stopElementId.ts` | passed | 1 |  |  |
| `components/views/walkthrough/walkthroughHeaderFit.ts` | passed | 1 |  |  |
| `lib/diff/diffFind.ts` | passed | 13 |  |  |
| `lib/diff/findWord.ts` | passed | 9 |  |  |
| `lib/diff/hideWhitespaceChanges.ts` | passed | 14 |  |  |
| `lib/git/branchNameGenerator.ts` | passed | 3 |  |  |
| `lib/gitPushEvents.ts` | passed | 90 |  |  |
| `lib/gitRepositoryUnreadable.ts` | passed | 6 |  |  |
| `lib/gitStatusInvalidation.ts` | passed | 4 |  |  |
| `lib/reviewedFiles.ts` | passed | 34 | yes |  |
| `lib/source-control/changeRequestCopy.ts` | passed | 7 |  |  |
| `lib/source-control/prVisualState.ts` | passed | 4 |  |  |
| `lib/source-control/projectPath.ts` | passed | 13 |  |  |
| `lib/source-control/providers/terminology.ts` | passed | 2 |  |  |
| `lib/source-control/reviewDismissal.ts` | passed | 2 |  |  |
| `lib/source-control/reviewLabels.ts` | passed | 4 |  |  |
| `lib/source-control/reviewThreads.ts` | passed | 2 |  |  |
| `lib/source-control/types.ts` | passed | 10 |  |  |
| `lib/walkthrough/model.ts` | passed | 9 |  |  |
| `components/code/carryHighlightedLines.ts` | passed | 3 |  |  |
| `components/views/fileContentPoller.ts` | passed | 8 |  |  |
| `components/views/fileEditorContent.ts` | passed | 3 |  |  |
| `components/views/fileStatChange.ts` | passed | 9 |  |  |
| `components/views/files/directoryRequests.ts` | passed | 3 |  |  |
| `components/views/files/documentVersions.ts` | passed | 8 |  |  |
| `components/views/files/fileCanvas.ts` | passed | 3 |  |  |
| `components/views/files/fileTreeRow.ts` | passed | 9 |  |  |
| `components/views/files/fileTreeStatus.ts` | passed | 2 |  |  |
| `components/views/files/gitBaselineTarget.ts` | passed | 8 | yes |  |
| `components/views/files/previews/artifactMeta.ts` | passed | 14 |  |  |
| `components/views/files/previews/cellTraces.ts` | passed | 9 |  |  |
| `components/views/files/previews/delimitedText.ts` | passed | 24 |  |  |
| `components/views/files/previews/imageZoom.ts` | passed | 10 |  |  |
| `components/views/files/previews/pdfZoom.ts` | passed | 11 |  |  |
| `components/views/files/previews/tableDelimiter.ts` | passed | 24 |  |  |
| `components/views/files/previews/tableHistory.ts` | passed | 7 |  |  |
| `components/views/files/previews/workbook/formulaText.ts` | passed | 58 |  |  |
| `components/views/files/previews/workbook/model.ts` | passed | 19 |  |  |
| `components/views/files/uploadFailure.ts` | passed | 14 |  |  |
| `lib/api/files-api.ts` | passed | 4 |  |  |
| `lib/fileContentInvalidation.ts` | passed | 2 |  |  |
| `lib/fileEditorAutosave.ts` | passed | 9 |  |  |
| `lib/fileOpenLimits.ts` | passed | 12 |  |  |
| `lib/fileTypeIconIds.ts` | passed | 4 |  |  |
| `lib/guests/popovers.ts` | reclassified | 22 |  | runs the same in QuickJS (22 cases), but it uses what only a browser has (no-DOM type check: TS2812: Property 'isConnected' does not exist on type 'HTMLIFrameElement'. Try changing the 'lib' compiler option to include 'dom'.) |
| `lib/guests/surface-viewers.ts` | passed | 7 |  |  |
| `lib/guests/tracker-reads.ts` | passed | 22 |  |  |
| `components/terminal/terminalChunkReplay.ts` | passed | 6 |  |  |
| `lib/ghostty/boxDrawing.ts` | passed | 12 |  |  |
| `lib/ghostty/terminalLinks.ts` | passed | 4 |  |  |
| `lib/terminalInput.ts` | passed | 1 |  |  |
| `lib/terminalShell.ts` | passed | 3 |  |  |
| `lib/terminalTheme.ts` | passed | 6 |  |  |
| `lib/theme/color.ts` | passed | 51 |  |  |
| `components/session/branchValidationRequests.ts` | passed | 2 |  |  |
| `components/session/directoryExplorerStart.ts` | passed | 18 | yes |  |
| `components/session/prWorktreeConfig.ts` | passed | 3 |  |  |
| `components/session/project-context/openPlanViews.ts` | passed | 7 |  |  |
| `components/session/project-context/todoList.ts` | passed | 16 |  |  |
| `components/session/scheduledTasksRequests.ts` | passed | 6 |  |  |
| `components/session/sessionActivityDurationFormat.ts` | passed | 14 |  |  |
| `components/session/sessionRenameKeyboard.ts` | passed | 7 | yes |  |
| `components/session/spaces/spaceActionText.ts` | passed | 1 |  |  |
| `components/session/worktreeCreateKeyboard.ts` | passed | 9 | yes |  |
| `lib/agentMemoryBadges.ts` | passed | 11 |  |  |
| `lib/leadAvatar.ts` | passed | 19 | yes |  |
| `lib/sessionAssistMetadata.ts` | passed | 4 |  |  |
| `lib/sessionBtwMetadata.ts` | passed | 9 | yes |  |
| `lib/sessionFolders/folderScopes.ts` | passed | 4 | yes |  |
| `lib/sessionGoalMetadata.ts` | passed | 15 |  |  |
| `lib/sessionGoalPresentation.ts` | passed | 3 |  |  |
| `lib/sessionGoalTurnLimit.ts` | passed | 1 |  |  |
| `lib/sessionReviewMetadata.ts` | passed | 63 |  |  |
| `lib/spaces/model-access.ts` | passed | 6 |  |  |
| `lib/spaces/registry-domains.ts` | passed | 3 |  |  |
| `lib/systemReminder.ts` | passed | 5 |  |  |
| `lib/browser/annotationOverlay.ts` | passed | 8 |  |  |
| `lib/browser/annotationOverlayClose.ts` | passed | 2 |  |  |
| `lib/browser/annotationPrompt.ts` | passed | 13 |  |  |
| `lib/browser/contract.ts` | passed | 9 |  |  |
| `lib/browser/crashRecovery.ts` | passed | 5 |  |  |
| `lib/browser/liveTabs.ts` | passed | 8 |  |  |
| `lib/browser/pageActions.ts` | passed | 29 |  |  |
| `lib/browser/sandboxStorage.ts` | passed | 1 |  |  |
| `lib/browser/viewport.ts` | passed | 18 |  |  |
| `components/sections/usage/claudeConnection.ts` | passed | 1 | yes |  |
| `components/usage/usageModelSelection.ts` | passed | 9 |  |  |
| `components/views/usage/usageHistoryModel.ts` | passed | 6 |  |  |
| `components/views/usage/usageStatsFormat.ts` | passed | 8 |  |  |
| `components/views/usage/usageStatsModel.ts` | passed | 20 (+2 excluded) |  |  |
| `lib/quota/model-families.ts` | passed | 15 |  |  |
| `lib/worktrees/mergedWorktreeCleanup.ts` | passed | 9 |  |  |
| `components/ui/commandPaletteFilesState.ts` | passed | 4 | yes |  |
| `components/ui/commandPaletteMatches.ts` | passed | 4 | yes |  |
| `lib/search/matchSegments.ts` | passed | 5 |  |  |
| `lib/search/omniQuery.ts` | passed | 2 |  |  |
| `lib/search/subsequenceSearch.ts` | passed | 17 |  |  |
| `apps/appBootReady.ts` | passed | 1 |  |  |
| `apps/connectionHeartbeatTrace.ts` | passed | 3 |  |  |
| `apps/mobileAutoConnectGate.ts` | passed | 1 |  |  |
| `apps/mobileChangesCommitRequest.ts` | passed | 2 | yes |  |
| `apps/mobileChangesOperations.ts` | passed | 1 | yes |  |
| `apps/mobileConnectionUi.ts` | passed | 2 |  |  |
| `apps/mobileDirtySwitch.ts` | passed | 1 |  |  |
| `apps/mobileFileRequest.ts` | passed | 6 | yes |  |
| `apps/mobileFilesList.ts` | passed | 4 |  |  |
| `apps/mobilePaths.ts` | passed | 23 | yes |  |
| `apps/mobileSessionTitle.ts` | passed | 8 |  |  |
| `apps/mobileSidebar/mobileCurrentRow.ts` | passed | 14 |  |  |
| `apps/mobileSidebar/mobileSidebarGeometry.ts` | passed | 8 |  |  |
| `components/auth/sessionAuthGateState.ts` | passed | 4 |  |  |
| `components/desktop/desktopSshPhase.ts` | passed | 32 |  |  |
| `components/update/openCodeUpdateDedup.ts` | passed | 29 |  |  |
| `lib/account/phonePageGenerations.ts` | passed | 6 |  |  |
| `lib/account/phonePush.ts` | passed | 4 |  |  |
| `lib/mobileWorkspaceTabs.ts` | passed | 10 | yes |  |
| `lib/motion/springs.ts` | passed | 14 |  |  |
| `lib/router/types.ts` | passed | 3 |  |  |
| `lib/surfaces/registry.ts` | passed | 113 | yes |  |
| `lib/theme/daypart.ts` | passed | 3 |  |  |
| `lib/theme/transparency.ts` | passed | 9 |  |  |
| `lib/trackerItemRequests.ts` | passed | 5 |  |  |
| `sync/first-server-connect.ts` | passed | 5 |  |  |
| `sync/session-navigation.ts` | passed | 3 |  |  |
| `components/onboarding/desktopRecoveryRouting.ts` | passed | 12 |  |  |
| `components/references/acrossRepositories.ts` | passed | 49 | yes |  |
| `components/sourceBoard/branchAction.ts` | passed | 5 |  |  |
| `components/sourceBoard/mergeChoice.ts` | passed | 22 | yes |  |
| `components/ui/contextUsageReading.ts` | passed | 2 |  |  |
| `components/views/markdownPreviewFind.ts` | reclassified | 7 |  | runs the same in QuickJS (7 cases), but it uses what only a browser has (no-DOM type check: TS2812: Property 'ownerDocument' does not exist on type 'HTMLElement'. Try changing the 'lib' compiler option to include 'dom'.) |
| `components/views/markdownPreviewHeadings.ts` | reclassified | 6 |  | runs the same in QuickJS (6 cases), but it uses what only a browser has (no-DOM type check: TS2812: Property 'querySelectorAll' does not exist on type 'Element'. Try changing the 'lib' compiler option to include 'dom'.) |
| `components/views/pendingFileNavigation.ts` | passed | 6 |  |  |
| `components/views/turnSnapshotDiff.ts` | passed | 3 |  |  |
| `lib/integrations-catalog/brand-icons.ts` | passed | 4 |  |  |
| `lib/integrations-catalog/registry.ts` | passed | 9 |  |  |
| `lib/multirun/laneStatus.ts` | passed | 6 | yes |  |
| `lib/multirun/memberLocation.ts` | passed | 5 | yes |  |
| `lib/planSaveQueue.ts` | passed | 7 |  |  |
| `lib/trackers/containerTree.ts` | passed | 5 |  |  |
| `components/comments/PierreDiffCommentUtils.ts` | passed | 16 |  |  |
| `components/comments/wholeFileComment.ts` | passed | 3 |  |  |
| `components/icon/sprite.ts` | passed | 4 |  |  |
| `components/layout/contextBreakdown.ts` | passed | 5 |  |  |
| `components/layout/contextPanelPaths.ts` | passed | 1 |  |  |
| `components/layout/guestRailIconMask.ts` | passed | 3 |  |  |
| `components/layout/titlebarControlsWidth.ts` | reclassified | 2 |  | runs the same in QuickJS (2 cases), but it uses what only a browser has (no-DOM type check: TS2812: Property 'style' does not exist on type 'HTMLElement'. Try changing the 'lib' compiler option to include 'dom'.) |
| `components/model-picker/indexSelectionStore.ts` | passed | 5 |  |  |
| `components/references/referenceBaseChange.ts` | passed | 8 |  |  |
| `components/references/referenceCommentDrafts.ts` | passed | 8 |  |  |
| `components/references/referenceControls.ts` | passed | 4 |  |  |
| `components/references/referencePickerItems.ts` | passed | 28 | yes |  |
| `components/references/referenceTimeline.ts` | passed | 6 |  |  |
| `components/references/resolveComposerReferences.ts` | passed | 30 | yes |  |
| `components/references/reviewDismissal.ts` | passed | 7 |  |  |
| `components/references/reviewerEntries.ts` | passed | 10 |  |  |
| `components/references/trackerCollapsibles.ts` | passed | 5 |  |  |
| `components/references/trackerFilterMemory.ts` | passed | 4 |  |  |
| `components/ui/dropdown-menu.styles.ts` | passed | 5 |  |  |
| `components/ui/dropdown-navigation.ts` | passed | 3 | yes |  |
| `components/ui/openChamberLogoArt.ts` | passed | 1 |  |  |
| `components/ui/providerLogoFallback.ts` | passed | 2 |  |  |
| `lib/account/backend.ts` | passed | 3 |  |  |
| `lib/agentColors.ts` | failed | 0 |  | lib/agentColors.test.ts: QuickJS: 2 of 7 cases differ; aliases, near-duplicates and the Build green do not consume separate palette slots: failed: ReferenceError: structuredClone is not defined |
| `lib/api/source-control-errors.ts` | passed | 5 |  |  |
| `lib/api/types.ts` | failed | 0 |  | lib/gitApiHttp.test.ts: QuickJS: 7 of 76 cases differ; gitApiHttp network operations > rejects a stale-runtime completion without invalidating the active runtime cache: failed: TypeError: Invalid URL: /api/git/status?directory=%2Frepo-runtime-scope |
| `lib/colorPresets.ts` | passed | 4 |  |  |
| `lib/commentAnchor.ts` | passed | 17 |  |  |
| `lib/concurrency.ts` | passed | 7 |  |  |
| `lib/configSync.ts` | passed | 12 |  |  |
| `lib/configUpdate.ts` | passed | 10 |  |  |
| `lib/contextObligatoryMessages.ts` | passed | 9 |  |  |
| `lib/contextWindow/routing.ts` | passed | 8 |  |  |
| `lib/diff/pullRequestSnapshotCache.ts` | passed | 4 |  |  |
| `lib/easter-eggs/copy/ar.ts` | passed | 28 (+2 excluded) |  |  |
| `lib/easter-eggs/copy/de.ts` | passed | 28 (+2 excluded) |  |  |
| `lib/easter-eggs/copy/en.ts` | passed | 28 (+2 excluded) |  |  |
| `lib/easter-eggs/copy/es.ts` | passed | 28 (+2 excluded) |  |  |
| `lib/easter-eggs/copy/fr.ts` | passed | 28 (+2 excluded) |  |  |
| `lib/easter-eggs/copy/gl.ts` | passed | 28 (+2 excluded) |  |  |
| `lib/easter-eggs/copy/he.ts` | passed | 28 (+2 excluded) |  |  |
| `lib/easter-eggs/copy/it.ts` | passed | 28 (+2 excluded) |  |  |
| `lib/easter-eggs/copy/ja.ts` | passed | 28 (+2 excluded) |  |  |
| `lib/easter-eggs/copy/ko.ts` | passed | 28 (+2 excluded) |  |  |
| `lib/easter-eggs/copy/nl.ts` | passed | 28 (+2 excluded) |  |  |
| `lib/easter-eggs/copy/pl.ts` | passed | 28 (+2 excluded) |  |  |
| `lib/easter-eggs/copy/pt-BR.ts` | passed | 28 (+2 excluded) |  |  |
| `lib/easter-eggs/copy/tr.ts` | passed | 28 (+2 excluded) |  |  |
| `lib/easter-eggs/copy/uk.ts` | passed | 28 (+2 excluded) |  |  |
| `lib/easter-eggs/copy/zh-CN.ts` | passed | 28 (+2 excluded) |  |  |
| `lib/easter-eggs/copy/zh-TW.ts` | passed | 28 (+2 excluded) |  |  |
| `lib/fontOptions.ts` | passed | 4 |  |  |
| `lib/guests/update-notice.ts` | passed | 1 |  |  |
| `lib/i18n/format.ts` | passed | 14 (+1 excluded) |  |  |
| `lib/ime.ts` | passed | 5 |  |  |
| `lib/invisibleText.ts` | passed | 2 |  |  |
| `lib/locations/localProjectRoots.ts` | passed | 1 | yes |  |
| `lib/messages/executionMeta.ts` | passed | 6 |  |  |
| `lib/messages/inlineMessageLinks.ts` | passed | 3 |  |  |
| `lib/messages/messageText.ts` | passed | 20 |  |  |
| `lib/messages/providerAuthError.ts` | passed | 8 |  |  |
| `lib/messages/referenceLinkChip.ts` | passed | 13 | yes |  |
| `lib/messages/sessionMentionChip.ts` | passed | 8 |  |  |
| `lib/metadataParse.ts` | passed | 13 |  |  |
| `lib/miniChatWindow.ts` | passed | 12 |  |  |
| `lib/modelDisplay.ts` | passed | 7 |  |  |
| `lib/modelVariants.ts` | passed | 5 |  |  |
| `lib/motion/rowDisclosure.ts` | passed | 4 |  |  |
| `lib/multirun/title.ts` | passed | 11 |  |  |
| `lib/nestedRepositories.ts` | passed | 11 | yes |  |
| `lib/opencode/directory-headers.ts` | passed | 12 |  |  |
| `lib/opencode/json.ts` | passed | 8 (+1 excluded) |  |  |
| `lib/opencode/message-ownership.ts` | passed | 13 |  |  |
| `lib/opencode/model.ts` | passed | 272 |  |  |
| `lib/opencode/opencode-namespace-tools.ts` | passed | 9 |  |  |
| `lib/opencode/provider-catalog.ts` | passed | 7 |  |  |
| `lib/opencode/skill-mentions.ts` | passed | 9 |  |  |
| `lib/opencode/tool-name.ts` | passed | 6 |  |  |
| `lib/opencode/toolRowPreview.ts` | passed | 15 |  |  |
| `lib/path-utils.ts` | passed | 16 |  |  |
| `lib/projectActions.ts` | passed | 3 |  |  |
| `lib/projectRepositories.ts` | passed | 22 | yes |  |
| `lib/quota/providers/index.ts` | passed | 3 |  |  |
| `lib/quota/windowKeys.ts` | passed | 8 |  |  |
| `lib/relay/transport-error.ts` | failed | 0 |  | lib/relay/tunnel-client.test.ts: QuickJS: 2 of 27 cases differ; createRelayTunnelClient > a body source with zero chunks still delivers an explicit empty body frame: value 3 of 5 differs (Bun expect {"frameType":1,"streamId":1,"payload":Uint8Array[123,34,109,101,116,104,1, QuickJS expect {"frameType":1,"streamId":1,"payload":Uint8Array[123,34,109,101,116,104,1) |
| `lib/routing/autoModel.ts` | passed | 4 |  |  |
| `lib/routing/contextWindowLimits.ts` | passed | 11 | yes |  |
| `lib/settings/pageTitle.ts` | passed | 2 |  |  |
| `lib/settings/settingValue.ts` | passed | 6 |  |  |
| `lib/shiki/pierreDiffTint.ts` | passed | 1 |  |  |
| `lib/shiki/textMateThemeFromAppTheme.ts` | passed | 25 |  |  |
| `lib/snippetNames.ts` | passed | 4 |  |  |
| `lib/spaces/space-creation-requests.ts` | passed | 6 |  |  |
| `lib/surfaces/modes.ts` | passed | 7 |  |  |
| `lib/theme/readableColors.ts` | passed | 5 |  |  |
| `lib/timezones.ts` | passed | 3 |  |  |
| `lib/trackers/extension.ts` | passed | 8 |  |  |
| `lib/trackers/itemContext.ts` | passed | 2 |  |  |
| `lib/trackers/legacyLinear.ts` | passed | 11 |  |  |
| `lib/trackers/presentation.ts` | passed | 10 |  |  |
| `lib/trackers/projectMapping.ts` | passed | 8 |  |  |
| `lib/trackers/stateLook.ts` | passed | 10 |  |  |
| `lib/typography.ts` | passed | 20 |  |  |
| `lib/voice/summarize.ts` | passed | 6 |  |  |
| `lib/walkthrough/types.ts` | passed | 7 |  |  |
| `lib/workflows/availability.ts` | passed | 3 |  |  |
| `lib/workspace/zoneDropTargets.ts` | passed | 7 |  |  |
| `lib/workspace/zoneFit.ts` | passed | 5 |  |  |
| `lib/worktrees/worktreePaths.ts` | passed | 9 | yes |  |
| `lib/worktrees/worktreeRemovalFlow.ts` | passed | 21 | yes |  |
| `lib/worktrees/worktreeSourceBranchPreference.ts` | passed | 6 |  |  |
| `share-document/shims/desktop.ts` | passed | 2 |  |  |
| `share-document/shims/effective-directory.ts` | passed | 1 |  |  |
| `share-document/shims/emoji-picker.ts` | passed | 2 |  |  |
| `share-document/shims/extension-block-frame.tsx` | reclassified | 0 |  | no test: needs cases from the source |
| `stores/config/directorySnapshots.ts` | passed | 10 |  |  |
| `stores/gitDiffReads.ts` | passed | 7 |  |  |
| `stores/gitStatusMerge.ts` | passed | 13 |  |  |
| `stores/globalSessionStructure.ts` | passed | 2 | yes |  |
| `stores/nestedRepoDiscovery.ts` | passed | 4 |  |  |
| `stores/sessionListProjection.ts` | passed | 7 |  |  |
| `stores/skillVisibility.ts` | passed | 11 |  |  |
| `stores/ui/agentActions.ts` | passed | 10 |  |  |
| `stores/ui/modelActions.ts` | passed | 27 |  |  |
| `stores/ui/notificationActions.ts` | passed | 5 |  |  |
| `stores/utils/notificationTemplates.ts` | passed | 10 |  |  |
| `stores/utils/tokenUtils.ts` | passed | 31 |  |  |
| `sync/child-session-discovery.ts` | passed | 2 |  |  |
| `sync/connection-lost-error.ts` | passed | 7 |  |  |
| `sync/directory-recovery-snapshots.ts` | passed | 16 |  |  |
| `sync/event-coalescing.ts` | passed | 22 |  |  |
| `sync/forked-session.ts` | passed | 5 |  |  |
| `sync/interrupted-turn-recovery.ts` | passed | 25 |  |  |
| `sync/location-scoped-forms.ts` | passed | 1 |  |  |
| `sync/optimistic.ts` | passed | 68 |  |  |
| `sync/prompts-in-flight.ts` | passed | 14 |  |  |
| `sync/runtime-live-memory.ts` | passed | 8 |  |  |
| `sync/sanitize.ts` | passed | 6 |  |  |
| `sync/send-failure-log.ts` | passed | 6 |  |  |
| `sync/session-cache.ts` | passed | 14 | yes |  |
| `sync/session-child-links.ts` | passed | 8 |  |  |
| `sync/session-children-fallback.ts` | passed | 12 |  |  |
| `sync/session-directory-resolution.ts` | passed | 10 |  |  |
| `sync/session-event-freshness.ts` | passed | 3 |  |  |
| `sync/session-lineage-loader.ts` | passed | 3 |  |  |
| `sync/session-move-confirmation.ts` | passed | 7 |  |  |
| `sync/session-moves.ts` | passed | 4 |  |  |
| `sync/session-opening-inbox.ts` | passed | 10 |  |  |
| `sync/session-restore-rule.ts` | passed | 8 |  |  |
| `sync/session-worktree-contract.ts` | passed | 39 | yes |  |
| `sync/sync-empty-values.ts` | passed | 2 |  |  |
| `sync/types.ts` | failed | 0 |  | sync/__tests__/event-reducer.test.js: QuickJS: 5 of 5 cases differ; applyDirectoryEvent > does not duplicate overlapping delta text after a newer part.updated replaces an older one: failed: ReferenceError: structuredClone is not defined |
| `sync/user-message-history.ts` | passed | 8 |  |  |
| `lib/i18n/textDirection.ts` | passed | 53 |  |  |
| `lib/fileSize.ts` | passed | 3 |  |  |
| `lib/jsonTreeUtils.ts` | passed | 5 |  |  |
| `components/chat/engine/native/assistant/assistantEnvironment.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, @pierre/diffs, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/engine/native/assistant/assistantRowInput.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `components/chat/engine/native/assistant/reasoningPart.ts` | reclassified | 0 | yes | its own graph: bundle failed: Could not resolve: "../assets/icons/file-types/sprite.svg?url" |
| `components/chat/engine/native/canonicalHtml.ts` | reclassified | 0 |  | no runnable test: the linked tests never load it (components/chat/engine/native/assistant/assistantMessage.parity.test.tsx: the test file is JSX) |
| `components/chat/engine/native/dom.ts` | reclassified | 0 | yes | no runnable test: the linked tests never load it (components/chat/engine/native/islandHub.test.tsx: the test file is JSX) |
| `components/chat/engine/native/islandHub.ts` | reclassified | 0 |  | no runnable test: the linked tests never load it (components/chat/engine/native/assistant/assistantMessage.parity.test.tsx: the test file is JSX) |
| `components/chat/engine/native/markdown/codeActionBlur.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `components/chat/engine/native/markdown/index.ts` | reclassified | 0 | yes | its own graph: bundle failed: Could not resolve: "../assets/icons/file-types/sprite.svg?url" |
| `components/chat/engine/native/markdown/nativeCodeActions.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, @base-ui/react/menu, @base-ui/react/tooltip, react/jsx-dev-runtime |
| `components/chat/engine/native/markdown/nativeMarkdown.ts` | reclassified | 0 | yes | its own graph: bundle failed: Could not resolve: "../assets/icons/file-types/sprite.svg?url" |
| `components/chat/engine/native/nativeRowRenderer.ts` | reclassified | 0 | yes | its own graph: bundle failed: Could not resolve: "../assets/icons/file-types/sprite.svg?url" |
| `components/chat/engine/native/overlayDismiss.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `components/chat/engine/native/rows/noticeEnvironment.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/engine/native/rows/turnFold.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime |
| `components/chat/engine/native/testing/dom.ts` | reclassified | 0 |  | b: its graph imports happy-dom |
| `components/chat/engine/native/testing/parity.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, @pierre/diffs, heic2any, react-dom, react-dom/client, react/jsx-dev-runtime, sonner |
| `components/chat/engine/native/tools/index.ts` | reclassified | 0 | yes | its own graph: bundle failed: Could not resolve: "../assets/icons/file-types/sprite.svg?url" |
| `components/chat/engine/native/tools/patchFiles.ts` | reclassified | 0 | yes | its own graph: bundle failed: Could not resolve: "../assets/icons/file-types/sprite.svg?url" |
| `components/chat/engine/native/tools/useNativeToolRowsEnvironment.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/engine/native/useNativeContext.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, @pierre/diffs, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/engine/native/user/userEnvironment.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, @pierre/diffs, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/engine/transcriptIdleBuild.ts` | reclassified | 4 | yes | runs the same in QuickJS (4 cases), but it uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `components/chat/engine/transcriptList.ts` | reclassified | 0 | yes | b: its graph imports streamdown |
| `components/chat/lib/scroll/followGlide.ts` | reclassified | 0 | yes | no runnable test: components/chat/lib/scroll/followGlide.test.ts: graph: imports happy-dom |
| `components/chat/lib/scroll/followScroll.ts` | reclassified | 7 |  | runs the same in QuickJS (7 cases), but it uses what only a browser has (no-DOM type check: TS2812: Property 'scrollHeight' does not exist on type 'HTMLElement'. Try changing the 'lib' compiler option to include 'dom'.) |
| `components/chat/lib/scroll/followStops.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `components/chat/lib/scroll/keyboardFollowGlide.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `components/chat/lib/scroll/liveFollow.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `components/chat/lib/scroll/messageViewportAnchor.ts` | reclassified | 0 |  | no runnable test: components/chat/lib/scroll/messageViewportAnchor.test.ts: graph: imports happy-dom |
| `components/chat/lib/scroll/retireScrollContent.ts` | reclassified | 0 |  | no runnable test: components/chat/lib/scroll/retireScrollContent.test.ts: graph: imports happy-dom |
| `components/chat/lib/scroll/scrollSpy.ts` | reclassified | 0 | yes | no runnable test: components/chat/lib/scroll/scrollSpy.test.ts: graph: imports happy-dom |
| `components/chat/lib/scroll/sessionScrollMemory.ts` | reclassified | 5 | yes | runs the same in QuickJS (5 cases), but it uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `components/chat/lib/scroll/timelineScrollIntent.ts` | reclassified | 0 |  | no runnable test: components/chat/lib/scroll/timelineScrollIntent.test.ts: graph: imports happy-dom |
| `components/chat/lib/turns/activityGroups.ts` | reclassified | 11 | yes | runs the same in QuickJS (11 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `components/chat/lib/turns/answerChunks.ts` | reclassified | 0 |  | b: its graph imports streamdown |
| `components/chat/lib/turns/answerPreview.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `components/chat/lib/turns/exchanges.ts` | reclassified | 0 | yes | no runnable test: components/chat/lib/turns/exchanges.test.ts: graph: imports streamdown |
| `components/chat/lib/turns/liveActivity.ts` | reclassified | 26 | yes | runs the same in QuickJS (26 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `components/chat/lib/turns/liveActivitySummary.ts` | passed | 26 | yes |  |
| `components/chat/lib/turns/liveRowParts.ts` | reclassified | 4 | yes | runs the same in QuickJS (4 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `components/chat/lib/turns/projectTurnRecords.ts` | reclassified | 64 | yes | runs the same in QuickJS (64 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `components/chat/lib/turns/projectTurnSummary.ts` | passed | 6 | yes |  |
| `components/chat/lib/turns/replyStarts.ts` | reclassified | 0 | yes | b: its graph imports streamdown |
| `components/chat/lib/turns/rowSizeEstimate.ts` | reclassified | 0 | yes | b: its graph imports streamdown |
| `components/chat/lib/turns/stepExpansion.ts` | reclassified | 0 | yes | b: its graph imports streamdown |
| `components/chat/lib/turns/stickyPrompt.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `components/chat/lib/turns/streamingTailEntry.ts` | reclassified | 10 | yes | runs the same in QuickJS (10 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `components/chat/lib/turns/timelineEntries.ts` | reclassified | 6 | yes | runs the same in QuickJS (6 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `components/chat/lib/turns/timelineRows.ts` | reclassified | 0 | yes | b: its graph imports streamdown |
| `components/chat/lib/turns/turnProjectionCache.ts` | reclassified | 6 | yes | runs the same in QuickJS (6 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `components/chat/lib/turns/unreadReply.ts` | reclassified | 0 | yes | no runnable test: components/chat/lib/turns/unreadReply.test.ts: graph: imports streamdown |
| `components/chat/lib/turns/windowTurns.ts` | passed | 8 | yes |  |
| `components/chat/message/body/useAssistantForkActions.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/message/body/useAssistantImageShare.ts` | reclassified | 0 | yes | its own graph: bundle failed: Could not resolve: "../assets/icons/file-types/sprite.svg?url" |
| `components/chat/message/body/useAssistantPlanActions.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime, sonner |
| `components/chat/message/body/useReviewTransferAction.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/message/body/useSessionProjectRef.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/message/copyAssistantText.ts` | reclassified | 0 | yes | its own graph: bundle failed: Could not resolve: "../assets/icons/file-types/sprite.svg?url" |
| `components/chat/message/frameSelection.ts` | reclassified | 0 |  | no runnable test: the linked tests never load it (components/chat/message/TextSelectionMenu.render.test.tsx: the test file is JSX) |
| `components/chat/message/hiddenUserMessage.ts` | reclassified | 2 | yes | runs the same in QuickJS (2 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `components/chat/message/imageExport.ts` | reclassified | 0 | yes | its own graph: bundle failed: Could not resolve: "../assets/icons/file-types/sprite.svg?url" |
| `components/chat/message/imagePreviewSource.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `components/chat/message/messageSliceContext.ts` | reclassified | 0 |  | no runnable test: the linked tests never load it (components/chat/engine/native/assistant/assistantMessage.parity.test.tsx: the test file is JSX) |
| `components/chat/message/normalizeUserDisplayParts.ts` | reclassified | 1 | yes | runs the same in QuickJS (1 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `components/chat/message/openTurnFileDiffInEditor.ts` | reclassified | 0 | yes | b: its graph imports @pierre/diffs |
| `components/chat/message/partUtils.ts` | reclassified | 6 | yes | runs the same in QuickJS (6 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `components/chat/message/parts/applyPatchEditorAction.ts` | reclassified | 0 | yes | b: its graph imports @pierre/diffs |
| `components/chat/message/parts/applyPatchFileEntries.ts` | reclassified | 0 | yes | b: its graph imports @pierre/diffs |
| `components/chat/message/parts/backgroundShellPart.ts` | passed | 6 | yes |  |
| `components/chat/message/parts/chatExternalLinkHref.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `components/chat/message/parts/foregroundShellStop.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/message/parts/htmlRender.ts` | reclassified | 35 | yes | runs the same in QuickJS (35 cases), but its runtime graph reaches components/chat/lib/visualKit.ts, which uses what only a browser has (no-DOM type check: TS2584: Cannot find name 'document'. Do you need to change your target library? Try changing the 'lib' compiler option to include 'dom'.) |
| `components/chat/message/parts/openChamberToolEnvelope.ts` | passed | 22 | yes |  |
| `components/chat/message/parts/opencodeToolResult.ts` | passed | 6 | yes |  |
| `components/chat/message/parts/renderPageImages.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/message/parts/saveFile.ts` | reclassified | 0 | yes | b: its graph imports @capacitor/app, @capacitor/core, @capacitor/keyboard, @capacitor/status-bar |
| `components/chat/message/parts/staticToolDetails.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `components/chat/message/parts/taskToolModel.ts` | reclassified | 0 | yes | its own graph: bundle failed: Could not resolve: "../assets/icons/file-types/sprite.svg?url" |
| `components/chat/message/parts/toolDiffUtils.ts` | reclassified | 0 | yes | b: its graph imports @pierre/diffs |
| `components/chat/message/parts/toolOutput.ts` | reclassified | 0 | yes | no runnable test: components/chat/message/parts/ToolPart.test.ts: graph: bundle failed: Could not resolve: "../assets/icons/file-types/sprite.svg?url" |
| `components/chat/message/parts/toolRenderUtils.ts` | passed | 4 | yes |  |
| `components/chat/message/parts/toolResultContext.ts` | reclassified | 0 | yes | b: it calls React's useContext, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/message/parts/toolRow/LiveDuration.tsx` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime |
| `components/chat/message/parts/toolRow/deferredExpandedContent.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `components/chat/message/parts/toolRow/subagentChildSession.ts` | reclassified | 0 | yes | its own graph: bundle failed: Could not resolve: "../assets/icons/file-types/sprite.svg?url" |
| `components/chat/message/parts/toolRow/toolChangeSummary.ts` | reclassified | 0 | yes | b: its graph imports @pierre/diffs |
| `components/chat/message/parts/toolRow/toolDescriptions.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `components/chat/message/parts/toolRow/toolDiagnostics.ts` | reclassified | 0 | yes | b: its graph imports @pierre/diffs |
| `components/chat/message/parts/toolRow/toolOutputText.ts` | reclassified | 0 | yes | its own graph: bundle failed: Could not resolve: "../assets/icons/file-types/sprite.svg?url" |
| `components/chat/message/parts/toolRow/toolRowStyles.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `components/chat/message/parts/toolRow/useOpenSubtask.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/message/parts/toolRow/useShownToolPart.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `components/chat/message/parts/toolRow/useToolRowOpenActions.ts` | reclassified | 0 | yes | b: its graph imports @pierre/diffs, react/jsx-dev-runtime |
| `components/chat/message/parts/toolRow/useToolRowTiming.ts` | reclassified | 0 |  | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/message/parts/useHtmlRenderTheme.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/message/parts/usePageAsk.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/message/parts/usePageDecline.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/message/parts/useShellOutput.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/message/parts/userTextPartContent.ts` | reclassified | 0 | yes | b: its graph imports @streamdown/cjk, @streamdown/math, heic2any, rehype-sanitize, streamdown |
| `components/chat/message/selectionCommentDictation.ts` | reclassified | 0 | yes | b: its graph imports react-dom |
| `components/chat/message/selectionCommentHandoff.ts` | reclassified | 0 | yes | b: its graph imports react-dom |
| `components/chat/message/selectionMarkdown.ts` | reclassified | 0 | yes | its own graph: bundle failed: Could not resolve: "../assets/icons/file-types/sprite.svg?url" |
| `components/chat/message/selectionOwner.ts` | reclassified | 0 |  | no runnable test: components/chat/message/selectionOwner.test.ts: graph: imports happy-dom |
| `components/chat/message/sessionNoticePresentation.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `components/chat/message/shadowSelection.ts` | reclassified | 0 | yes | its own graph: bundle failed: Could not resolve: "../assets/icons/file-types/sprite.svg?url" |
| `components/chat/message/timeFormat.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime |
| `components/chat/message/timelineNoticeToolParts.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `components/chat/message/toolOutputDialogMermaid.ts` | passed | 2 |  |  |
| `components/chat/message/useCopyMessageLink.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime, sonner |
| `components/chat/message/useDefaultDiffViewMode.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `components/chat/message/useFactsFit.ts` | reclassified | 0 |  | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/message/useOpenAttachment.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/message/useOpenTurnDiff.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, @pierre/diffs, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/message/useSelectionCommentState.ts` | reclassified | 0 |  | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/message/wake.ts` | reclassified | 7 | yes | runs the same in QuickJS (7 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `components/icon/iconSprite.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `components/layout/openGuestFrameSurface.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `contexts/theme-system-context.ts` | reclassified | 0 |  | no runnable test: components/chat/__tests__/issue-3036-stale-model.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @base-ui/react/menu, @base-ui/react/tooltip, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @dnd-kit/core, @dnd-kit/sortable, @dnd-kit/utilities, @openchamber/ui/lib/api/files-api, @openchamber/ui/lib/api/files-errors, @openchamber/ui/lib/api/types, @openchamber/ui/lib/desktop, @openchamber/ui/lib/gitApiHttp, @openchamber/ui/lib/locations/localProjectRoots, @openchamber/ui/lib/locations/location, @openchamber/ui/lib/nativeFileShare, @openchamber/ui/lib/opencode/client, @openchamber/ui/lib/router/notificationNavigation, @openchamber/ui/lib/runtime-fetch, @openchamber/ui/lib/runtime-switch, @openchamber/ui/lib/runtime-url, @openchamber/ui/lib/settings/surface, @openchamber/ui/lib/source-control/providers/descriptor, @openchamber/ui/lib/spaces/space-route, @openchamber/ui/lib/terminalApi, @openchamber/ui/lib/trackers/descriptor, @openchamber/ui/lib/trackers/legacyLinear, @openchamber/ui/stores/useDirectoryStore, @opencode/client, @tanstack/react-virtual, happy-dom, heic2any, react-dom, react-dom/client, react/jsx-dev-runtime, sonner |
| `hooks/clockPausedContext.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `hooks/useCommentAnchorRestore.ts` | reclassified | 0 | yes | b: its graph imports streamdown |
| `hooks/useCommentQuoteRects.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useDeferredExpandedContent.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useElementSize.ts` | reclassified | 0 |  | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useKeepFocusedElementInView.ts` | reclassified | 0 |  | b: it calls React's useLayoutEffect, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useNativeMarkdownNavigation.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/usePreviewDismissLayer.ts` | reclassified | 0 | yes | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/usePublishToolRowContent.ts` | reclassified | 0 |  | b: it calls React's useLayoutEffect, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useQuoteCommentEditor.ts` | reclassified | 0 | yes | b: its graph imports react-dom |
| `hooks/useReasoningBody.ts` | reclassified | 0 |  | b: its graph imports motion |
| `hooks/useRoundedBox.ts` | reclassified | 0 |  | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useSelectionCommentDictation.ts` | reclassified | 0 | yes | b: its graph imports react-dom |
| `hooks/useSelectionCommentHandoff.ts` | reclassified | 0 | yes | b: its graph imports react-dom, streamdown |
| `hooks/useStackedCommentField.ts` | reclassified | 0 |  | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useToolContentCompletion.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useToolPreviewOverlayState.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `lib/addSelectionToChat.ts` | reclassified | 0 | yes | its own graph: bundle failed: Could not resolve: "../assets/icons/file-types/sprite.svg?url" |
| `lib/agentStatus.ts` | reclassified | 0 |  | b: it calls Intl, which QuickJS answers differently or NSH's React shim does not run |
| `lib/contextWindow/owner.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/contextWindow/protocol.ts` | reclassified | 0 |  | no runnable test: lib/contextWindow/guest-surface.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, happy-dom, heic2any, react/jsx-dev-runtime, sonner |
| `lib/diagnostics/dialog-availability.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `lib/guests/provider-logos.ts` | reclassified | 0 | yes | b: lib/runtimeObjectUrl.ts calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `lib/guests/tool-presentation.ts` | passed | 29 |  |  |
| `lib/guests/useGuestIconSource.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `lib/openCodeStatus.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/opencode/cancelTool.ts` | passed | 2 |  |  |
| `lib/opencode/toolContentShells.ts` | passed | 65 |  |  |
| `lib/renderPageAnswer.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/secretRequestAnswer.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `lib/selectionOverlayRects.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `lib/theme/themeFonts.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `lib/timing/onIdle.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `lib/typeToComment.ts` | reclassified | 0 | yes | no runnable test: lib/typeToComment.test.ts: graph: imports happy-dom |
| `lib/voice/activeReading.ts` | passed | 8 |  |  |
| `sync/tool-content-completion.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/work-status/leaveWorkStatus.ts` | reclassified | 0 |  | b: it calls React's useContext, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/work-status/loadedSkills.ts` | passed | 6 | yes |  |
| `components/chat/work-status/presence.tsx` | reclassified | 0 |  | b: its graph imports react/jsx-dev-runtime |
| `components/chat/work-status/presenceContext.ts` | reclassified | 0 |  | b: it calls React's useContext, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/work-status/sections.ts` | passed | 25 |  |  |
| `components/chat/work-status/subagentActivity.ts` | reclassified | 12 | yes | runs the same in QuickJS (12 cases), but its runtime graph reaches lib/opencode/history-image.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'FileReader'.) |
| `components/chat/work-status/telemetry.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime |
| `components/chat/work-status/touchContext.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `components/chat/work-status/useLoadSessionTodos.ts` | reclassified | 0 | yes | b: it calls React's useEffect, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/work-status/useOpenChildSession.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/work-status/useSubagentCostRollup.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/work-status/useSubagentReports.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/work-status/useSubagentRows.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/work-status/useUnavailableWorkStatusSections.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/work-status/useWorkStatusExtensionSections.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/work-status/useWorkStatusSectionLayout.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/work-status/useWorkStatusVisibility.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/layout/useCurrentContextReading.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/layout/useRunStartedByAgent.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `components/mcp/useMcpDirectory.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/references/useCopyReferenceLink.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime, sonner |
| `hooks/useLimitResets.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useProjectActionsContext.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useWorkStatusAccounts.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/guests/status-view.ts` | reclassified | 12 | yes | runs the same in QuickJS (12 cases), but it uses what only a browser has (no-DOM type check: TS2584: Cannot find name 'document'. Do you need to change your target library? Try changing the 'lib' compiler option to include 'dom'.) |
| `stores/useSessionTodosStore.ts` | reclassified | 0 | yes | no runnable test: the linked tests never load it (apps/MobileStatusPane.tasks.test.tsx: the test file is JSX) |
| `sync/session-cost-alerts.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime, sonner |
| `sync/session-event-router.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/layout/fileTreeMoveDrag.ts` | reclassified | 0 | yes | b: components/views/files/view/fileViewPaths.ts calls localeCompare, which QuickJS answers differently or NSH's React shim does not run |
| `components/layout/sidebarFilesTree/dragData.ts` | reclassified | 0 | yes | b: components/views/files/view/fileViewPaths.ts calls localeCompare, which QuickJS answers differently or NSH's React shim does not run |
| `components/layout/sidebarFilesTree/fileNode.ts` | reclassified | 0 |  | b: it calls localeCompare, which QuickJS answers differently or NSH's React shim does not run |
| `components/layout/sidebarFilesTree/treeCache.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `components/layout/sidebarFilesTree/treePaths.ts` | reclassified | 0 | yes | b: components/views/files/view/fileViewPaths.ts calls localeCompare, which QuickJS answers differently or NSH's React shim does not run |
| `components/layout/sidebarFilesTree/useFileNameSearch.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/layout/sidebarFilesTree/useFileTreeDialogs.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime, sonner |
| `components/layout/sidebarFilesTree/useFileTreeDragDrop.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime, sonner |
| `components/layout/sidebarFilesTree/useFileTreeGitMarks.ts` | reclassified | 0 | yes | b: components/views/files/view/fileViewPaths.ts calls localeCompare, which QuickJS answers differently or NSH's React shim does not run |
| `components/layout/sidebarFilesTree/useFileTreeListing.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/layout/sidebarFilesTree/useFileTreeOpening.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime, sonner |
| `components/layout/sidebarFilesTree/useFileTreeToggle.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/layout/sidebarFilesTree/useVirtualFileTree.ts` | reclassified | 0 |  | b: its graph imports @tanstack/react-virtual |
| `components/layout/sidebarPendingWidth.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `components/session/sidebar/folders/newFolderRequest.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `components/session/sidebar/folders/sessionFolderCollision.ts` | reclassified | 0 |  | b: its graph imports @dnd-kit/core |
| `components/session/sidebar/folders/sessionFolderDrop.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/folders/useArchivedAutoFolders.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime |
| `components/session/sidebar/folders/useSidebarBulkActions.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/list/FolderFailureText.tsx` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime |
| `components/session/sidebar/list/SidebarTerminalActivity.tsx` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/list/authoritativeSessionCleanup.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/list/blockDrag.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `components/session/sidebar/list/goneFolderArchive.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/list/machineProjects.ts` | reclassified | 0 | yes | b: it calls localeCompare, which QuickJS answers differently or NSH's React shim does not run |
| `components/session/sidebar/list/projectSort.ts` | reclassified | 0 |  | b: it calls localeCompare, which QuickJS answers differently or NSH's React shim does not run |
| `components/session/sidebar/list/sessionBootstrapDemands.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime |
| `components/session/sidebar/list/sessionCollection.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/list/sessionListDirectories.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime |
| `components/session/sidebar/list/sidebarStructureKey.ts` | passed | 6 | yes |  |
| `components/session/sidebar/list/timelineEntries.ts` | reclassified | 0 | yes | b: components/session/sidebar/timelineDates.ts calls Intl, which QuickJS answers differently or NSH's React shim does not run |
| `components/session/sidebar/list/useAuthoritativeSessionCleanup.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/list/useProjectsInSidebarOrder.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/list/useSessionListSync.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/list/useSessionPrefetch.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/list/useSidebarGroupStatus.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/list/useSidebarReadsActivityTime.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/list/useSidebarRemoteWorks.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/listedChildren.ts` | reclassified | 4 | yes | runs the same in QuickJS (4 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `components/session/sidebar/pages/useSidebarPages.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/projects/sessionProjectListActions.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/projects/useGroupRefs.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime |
| `components/session/sidebar/projects/useProjectFolderMissing.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/projects/useProjectRepoStatus.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/projects/useProjectSessionLists.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `components/session/sidebar/projects/useProjectSessionSelection.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/projects/useSessionGrouping.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/projects/useSessionProjectViewState.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/projects/useSessionSidebarSections.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/projects/worktreeFirstSeen.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime |
| `components/session/sidebar/recent/sessionLocation.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime |
| `components/session/sidebar/retainSidebarRows.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/rowDrag.ts` | reclassified | 0 |  | b: its graph imports @dnd-kit/core, @dnd-kit/sortable |
| `components/session/sidebar/sections/sectionActions.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/sections/sectionMembership.ts` | passed | 20 | yes |  |
| `components/session/sidebar/sections/useSidebarLiveFacts.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/sections/useSidebarWorkSettings.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `components/session/sidebar/sections/workFacts.ts` | reclassified | 4 | yes | runs the same in QuickJS (4 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `components/session/sidebar/sessionSidebarRowModel.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/sessionSidebarVirtualization.ts` | reclassified | 0 | yes | no runnable test: components/session/sidebar/SessionSidebarRows.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, @tanstack/react-virtual, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/sessionWorktreeMenu.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/sessionWorktreeMenuLoader.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `components/session/sidebar/sessions/collapsedActivityState.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/sessions/holdSessionRowPosition.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `components/session/sidebar/sessions/nestedSessionOwnerDiscovery.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/sessions/rowBoxClick.ts` | reclassified | 0 |  | no runnable test: the linked tests never load it (components/session/sidebar/sessions/rowBoxClick.test.tsx: the test file is JSX) |
| `components/session/sidebar/sessions/sessionActionError.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/sessions/sessionFolderIdentity.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/sessions/sessionMenuPlacement.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/sessions/sessionNodeItemMemo.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/sessions/sessionNodeItemUtils.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/sessions/sessionOwnership.ts` | reclassified | 0 | yes | b: it calls localeCompare, which QuickJS answers differently or NSH's React shim does not run |
| `components/session/sidebar/sessions/sessionRowLayout.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/sessions/sessionRowOrder.tsx` | reclassified | 0 |  | b: its graph imports react/jsx-dev-runtime |
| `components/session/sidebar/sessions/sessionSubtreeActions.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/sessions/sessionWorkToggle.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/sessions/useExpandedParents.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime |
| `components/session/sidebar/sessions/useFolderGoneLabel.ts` | reclassified | 0 | yes | b: lib/i18n/useI18n.ts calls React's useContext, which QuickJS answers differently or NSH's React shim does not run |
| `components/session/sidebar/sessions/useLiveSessionNode.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/sessions/useProjectLeads.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/sessions/useRowGuestMarks.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/sessions/useRunWork.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/sessions/useScrollDismissedTooltip.ts` | reclassified | 0 |  | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `components/session/sidebar/sessions/useSessionActions.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/sessions/useSessionRefLines.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/sessions/useSessionRowContext.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/sessions/useSessionRowInteractions.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/sessions/useSessionRowLiveState.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/sessions/useSessionRowMenuState.ts` | reclassified | 0 |  | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/session/sidebar/sessions/useSessionRowPlace.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/sessions/useSessionRowRename.ts` | reclassified | 0 |  | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `components/session/sidebar/sessions/useSessionRowWork.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/sessions/useShowsOpenHiddenSession.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/sessions/useZoneProjectNames.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/shell/useSessionSearchEffects.ts` | reclassified | 0 |  | b: it calls React's useEffect, which QuickJS answers differently or NSH's React shim does not run |
| `components/session/sidebar/shell/useSidebarSearchState.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/shell/useSwitcherItems.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/sidebarConversationSearch.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/sourceControlDiscovery.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime |
| `components/session/sidebar/timelineDates.ts` | reclassified | 0 |  | b: it calls Intl, which QuickJS answers differently or NSH's React shim does not run |
| `components/session/sidebar/useSidebarConversationSearch.ts` | reclassified | 0 | yes | b: hooks/useConversationSearch.ts calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/session/sidebar/utils.tsx` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime |
| `components/session/sidebar/works/openSessionDraft.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/works/sidebarWorks.ts` | reclassified | 3 | yes | runs the same in QuickJS (3 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `components/session/sidebar/works/useClosePinnedWork.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/works/useMachineActionUnavailable.ts` | reclassified | 0 | yes | b: lib/i18n/useI18n.ts calls React's useContext, which QuickJS answers differently or NSH's React shim does not run |
| `components/session/sidebar/works/useSessionDraftRow.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/works/useWorktreeWork.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sidebar/works/workActions.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/ui/contextMenuKeyboard.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `components/ui/popup-scroller-ref.ts` | reclassified | 0 |  | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useConversationSearch.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useProjectFileManager.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useReportedMachineSession.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useShiftKeyHeld.ts` | reclassified | 0 |  | b: it calls React's useSyncExternalStore, which QuickJS answers differently or NSH's React shim does not run |
| `lib/guests/marks-store.ts` | failed | 0 | yes | lib/guests/marks-store.test.ts: QuickJS: 1 of 8 cases differ; useGuestMarksStore > an update that changes nothing keeps every list a row reads: failed: ReferenceError: structuredClone is not defined |
| `lib/locations/liveness.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/locations/machineProjectResolver.ts` | reclassified | 8 | yes | runs the same in QuickJS (8 cases), but its runtime graph reaches lib/vscodeBootstrap.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/windowedChildSession.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `lib/worktrees/readOnlySessionAssociation.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `stores/childSessionsWindow.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `stores/sessionLineage.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/performance-diagnostics.ts` | reclassified | 13 |  | runs the same in QuickJS (13 cases), but it uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `sync/sidebar-snapshot.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/viewport-store.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `sync/workflow-activity.ts` | reclassified | 0 |  | no runnable test: the linked tests never load it (components/session/sidebar/sections/useSidebarLiveFacts.test.tsx: the test file is JSX) |
| `components/chat/composer/input/useComposerPermissionSettings.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/permissionAutoAccept.ts` | passed | 4 | yes |  |
| `components/chat/permissionFilePreviews.ts` | reclassified | 0 |  | no runnable test: components/chat/PermissionCard.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/permissionSummary.ts` | reclassified | 0 |  | no runnable test: components/chat/PermissionCard.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/requestSource.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/sharePages/questions.ts` | passed | 11 |  |  |
| `components/chat/usePermissionResponse.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useFetchedSessionMessageParts.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `stores/permissionStore.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `stores/usePermissionHookStore.ts` | reclassified | 5 | yes | runs the same in QuickJS (5 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `stores/utils/permissionAutoAccept.ts` | passed | 9 |  |  |
| `stores/utils/permissionUtils.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `sync/directory-sync-hooks.ts` | reclassified | 0 | yes | b: it calls React's useSyncExternalStore, which QuickJS answers differently or NSH's React shim does not run |
| `sync/recoverable-questions.ts` | reclassified | 57 | yes | runs the same in QuickJS (57 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `sync/request-reveal.ts` | reclassified | 0 |  | b: it calls React's useSyncExternalStore, which QuickJS answers differently or NSH's React shim does not run |
| `sync/sync-runtime-context.ts` | reclassified | 0 |  | b: it calls React's useContext, which QuickJS answers differently or NSH's React shim does not run |
| `sync/use-session-permission-mode.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/vscode-permission-auto-accept.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/ChatInput.tsx` | reclassified | 0 | yes | its own graph: bundle failed: Could not resolve: "../assets/icons/file-types/sprite.svg?url" |
| `components/chat/ChatSurfaceContext.tsx` | reclassified | 0 |  | b: its graph imports react/jsx-dev-runtime |
| `components/chat/agentAvailability.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/appLinkConfirmation.ts` | reclassified | 5 | yes | runs the same in QuickJS (5 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `components/chat/appLinkInteractions.ts` | reclassified | 6 | yes | runs the same in QuickJS (6 cases), but it uses what only a browser has (no-DOM type check: TS2693: 'Element' only refers to a type, but is being used as a value here.) |
| `components/chat/attachmentCitations.ts` | reclassified | 0 | yes | b: its graph imports heic2any |
| `components/chat/btw/useBtwPanelState.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/chatColumnSession.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/chatPromptReadOnly.ts` | passed | 6 | yes |  |
| `components/chat/chatSurfaceContextValue.ts` | reclassified | 0 |  | no runnable test: the linked tests never load it (components/chat/engine/native/assistant/assistantMessage.parity.test.tsx: the test file is JSX) |
| `components/chat/column/ChatColumnProviders.tsx` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/column/ChatTranscriptContext.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `components/chat/column/RetainedDesktopTranscript.tsx` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/column/chatKeyboardNavigation.ts` | reclassified | 0 | yes | b: it calls React's useEffect, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/column/leadDigestDraft.ts` | reclassified | 0 | yes | no runnable test: components/chat/column/leadDigestState.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/column/leadReplies.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/column/leadTracks.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/column/useChatColumnControls.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/column/useChatColumnScope.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/column/useChatColumnSelection.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/column/useChatSearch.ts` | reclassified | 0 | yes | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/column/useColumnAutoReadAloud.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/column/useColumnHistory.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/column/useColumnMessages.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/column/useColumnPromptReadOnly.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/column/useColumnQuoteNavigation.ts` | reclassified | 0 |  | b: components/chat/hooks/chatQuoteHighlightStore.ts calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/column/useColumnSessionActivity.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/column/useColumnSessionLoad.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/column/useColumnTimelineScroll.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/column/useColumnTurnNavigation.ts` | reclassified | 0 | yes | b: it calls React's useEffect, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/column/useComposerPresentation.ts` | reclassified | 0 | yes | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/column/usePromptRail.ts` | reclassified | 0 | yes | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/column/useStatusOverlayHeight.ts` | reclassified | 0 |  | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/column/useTimelineReveal.ts` | reclassified | 0 |  | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/column/useWorkStatusPlacement.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/columnAgentLevel.ts` | reclassified | 2 | yes | runs the same in QuickJS (2 cases), but its runtime graph reaches lib/contextWindow/role.ts, which uses what only a browser has (no-DOM type check: TS7017: Element implicitly has an 'any' type because type 'typeof globalThis' has no index signature.) |
| `components/chat/commandAutocompleteItems.ts` | reclassified | 0 | yes | b: it calls localeCompare, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/components/activityDescription.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `components/chat/composer/attachments/dataTransfer.ts` | passed | 18 | yes |  |
| `components/chat/composer/attachments/filePaths.ts` | passed | 34 | yes |  |
| `components/chat/composer/attachments/inlineMentionAttachments.ts` | passed | 20 | yes |  |
| `components/chat/composer/comment/MobileCommentComposerContext.ts` | reclassified | 0 | yes | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/composer/comment/mobileCommentDraft.ts` | reclassified | 0 | yes | no runnable test: components/chat/composer/comment/__tests__/mobileCommentDraft.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/composer/comment/useMobileCommentComposerMode.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react-dom, react/jsx-dev-runtime, sonner |
| `components/chat/composer/composerReferences.ts` | passed | 68 | yes |  |
| `components/chat/composer/editor/ComposerEditorView.ts` | reclassified | 0 |  | b: its graph imports @codemirror/view |
| `components/chat/composer/editor/autocorrect.ts` | reclassified | 14 |  | runs the same in QuickJS (14 cases), but it uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'navigator'.) |
| `components/chat/composer/editor/bidi.ts` | reclassified | 0 | yes | b: its graph imports @codemirror/state, @codemirror/view |
| `components/chat/composer/editor/composerLanguage.ts` | reclassified | 0 | yes | its own graph: bundle failed: Could not resolve: "../assets/icons/file-types/sprite.svg?url" |
| `components/chat/composer/editor/dom.ts` | reclassified | 0 |  | no runnable test: components/chat/composer/editor/__tests__/dom.test.ts: graph: imports happy-dom |
| `components/chat/composer/editor/hostMouseDown.ts` | reclassified | 0 |  | no runnable test: components/chat/composer/editor/__tests__/hostMouseDown.test.ts: graph: imports @codemirror/state, @codemirror/view, happy-dom |
| `components/chat/composer/editor/imeNewline.ts` | reclassified | 0 |  | b: its graph imports @codemirror/state, @codemirror/view |
| `components/chat/composer/editor/inputRedirect.ts` | reclassified | 0 | yes | b: its graph imports @codemirror/view |
| `components/chat/composer/editor/theme.ts` | reclassified | 0 |  | b: its graph imports @codemirror/view |
| `components/chat/composer/editor/useComposerHeightLimit.ts` | reclassified | 0 |  | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/composer/editor/wordBoundaries.ts` | reclassified | 0 |  | b: its graph imports @codemirror/state, @codemirror/view |
| `components/chat/composer/input/ComposerLazyDialogs.ts` | reclassified | 0 | yes | its own graph: bundle failed: Could not resolve: "../assets/icons/file-types/sprite.svg?url" |
| `components/chat/composer/input/composerDraftIdentity.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/composer/input/composerMentionTokens.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/composer/input/createComposerKeyHandler.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `components/chat/composer/input/handleComposerSendFailure.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/composer/input/memoComposerControls.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @base-ui/react/menu, @base-ui/react/tooltip, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @dnd-kit/core, @dnd-kit/sortable, @dnd-kit/utilities, @opencode/client, @tanstack/react-virtual, heic2any, react-dom, react/jsx-dev-runtime, sonner |
| `components/chat/composer/input/recordLinkedReferences.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/composer/input/refuseSpaceModel.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/composer/input/runComposerActionCommand.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/composer/input/saveAttachmentsHeldForSend.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/composer/input/useComposerAbortPrompt.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/composer/input/useComposerAttachmentCompatibility.ts` | reclassified | 0 | yes | b: its graph imports heic2any, sonner |
| `components/chat/composer/input/useComposerAttachmentPreview.ts` | reclassified | 0 |  | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/composer/input/useComposerAttachmentWork.ts` | reclassified | 0 |  | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/composer/input/useComposerAutocompleteState.ts` | reclassified | 0 |  | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/composer/input/useComposerColumn.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/composer/input/useComposerCompletions.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/composer/input/useComposerControls.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/composer/input/useComposerDictation.ts` | reclassified | 0 | yes | b: its graph imports sonner |
| `components/chat/composer/input/useComposerDictationState.ts` | reclassified | 0 |  | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/composer/input/useComposerDraftHistory.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/composer/input/useComposerDraftTarget.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/composer/input/useComposerDraftText.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/composer/input/useComposerDropState.ts` | reclassified | 0 |  | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/composer/input/useComposerEditorActions.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/composer/input/useComposerEditorHandlers.ts` | reclassified | 0 |  | b: components/chat/composer/input/useStableHandler.ts calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/composer/input/useComposerEditorState.ts` | reclassified | 0 |  | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/composer/input/useComposerExpansion.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/composer/input/useComposerExternalSubmits.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/composer/input/useComposerFileDrop.ts` | reclassified | 0 | yes | b: its graph imports sonner |
| `components/chat/composer/input/useComposerFileIntake.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/composer/input/useComposerFilePicker.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/composer/input/useComposerFocus.ts` | reclassified | 0 |  | b: it calls React's useEffect, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/composer/input/useComposerGitStatus.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime, sonner |
| `components/chat/composer/input/useComposerHistorySearchState.ts` | reclassified | 0 |  | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/composer/input/useComposerHistoryValues.ts` | reclassified | 0 | yes | no runnable test: the linked tests never load it (components/chat/composer/input/useComposerHistoryValues.test.tsx: the test file is JSX) |
| `components/chat/composer/input/useComposerInlineContext.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/composer/input/useComposerLanguage.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/composer/input/useComposerLargePasteScope.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/composer/input/useComposerLargePasteState.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/composer/input/useComposerMentionAttachments.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/composer/input/useComposerMentionPaths.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/composer/input/useComposerMobileActions.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react-dom, react/jsx-dev-runtime, sonner |
| `components/chat/composer/input/useComposerMobilePanels.ts` | reclassified | 0 |  | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/composer/input/useComposerMobileShell.ts` | reclassified | 0 | yes | b: its graph imports react-dom |
| `components/chat/composer/input/useComposerParallelRun.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/composer/input/useComposerPaste.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/composer/input/useComposerPreferences.ts` | reclassified | 0 | yes | b: lib/hardwareKeyboard.ts calls React's useSyncExternalStore, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/composer/input/useComposerQueueActions.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/composer/input/useComposerQueueState.ts` | reclassified | 0 | yes | b: its graph imports @capacitor/app, heic2any |
| `components/chat/composer/input/useComposerReferenceActions.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/composer/input/useComposerReferenceDrafts.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/composer/input/useComposerReferencePicker.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/composer/input/useComposerReferencePickerState.ts` | reclassified | 0 |  | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/composer/input/useComposerReviewFlow.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/composer/input/useComposerRuntime.ts` | reclassified | 0 | yes | b: hooks/useRuntimeAPIs.ts calls React's useContext, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/composer/input/useComposerSelection.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/composer/input/useComposerSendActions.ts` | reclassified | 0 | yes | b: components/chat/composer/state/composerText.ts calls React's useSyncExternalStore, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/composer/input/useComposerSendAvailability.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/composer/input/useComposerSending.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/composer/input/useComposerSessionLifecycle.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/composer/input/useComposerSessionScope.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/composer/input/useComposerSubmission.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/composer/input/useStableHandler.ts` | reclassified | 0 |  | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/composer/language/tokenize.ts` | reclassified | 0 | yes | b: its graph imports @codemirror/lang-css, @codemirror/lang-html, @codemirror/lang-javascript, @codemirror/lang-json, @codemirror/lang-markdown, @codemirror/lang-python, @codemirror/language, @codemirror/language-data, @codemirror/legacy-modes/mode/shell, @lezer/highlight, heic2any |
| `components/chat/composer/language/triggers.ts` | reclassified | 0 | yes | b: lib/emoji/shortcodes.ts calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/composer/largeTextPaste.ts` | reclassified | 6 | yes | runs the same in QuickJS (6 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `components/chat/composer/linkedReferenceDrafts.ts` | reclassified | 6 | yes | runs the same in QuickJS (6 cases), but its runtime graph reaches components/chat/sharePages/received/pageText.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'DOMParser'.) |
| `components/chat/composer/parallel/useParallelComposer.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/composer/pastedSessionIds.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/composer/pendingComposerReferences.ts` | passed | 11 |  |  |
| `components/chat/composer/referenceLinks.ts` | passed | 24 | yes |  |
| `components/chat/composer/sessionReferences.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/composer/sharedPageChipDrafts.ts` | reclassified | 3 | yes | runs the same in QuickJS (3 cases), but its runtime graph reaches components/chat/sharePages/received/pageText.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'DOMParser'.) |
| `components/chat/composer/state/abortShortcutReach.ts` | reclassified | 1 |  | runs the same in QuickJS (1 cases), but it uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `components/chat/composer/state/composerText.ts` | reclassified | 0 |  | b: it calls React's useSyncExternalStore, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/composer/state/draftProjectPickerRequest.ts` | reclassified | 0 |  | no runnable test: the linked tests never load it (components/chat/composer/state/__tests__/draftProjectPickerRequest.test.tsx: the test file is JSX) |
| `components/chat/composer/state/machineTargetOptions.ts` | reclassified | 0 | yes | b: it calls localeCompare, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/composer/state/mobileComposerMorph.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `components/chat/composer/state/promptHistorySearch.ts` | passed | 5 |  |  |
| `components/chat/composer/state/promptHistorySearchRoute.ts` | reclassified | 0 |  | no runnable test: components/chat/composer/state/promptHistorySearchRoute.test.ts: graph: imports happy-dom |
| `components/chat/composer/state/useAutocompletePosition.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/composer/state/useComposerDraft.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/composer/state/useDictationOrigin.ts` | reclassified | 0 | yes | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/composer/state/useDraftTarget.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/composer/state/useFileMentionCheck.ts` | reclassified | 0 | yes | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/composer/state/useMachineWorktreeOptions.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/composer/state/useMessageHistory.ts` | reclassified | 0 |  | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/composer/state/useMobileComposerShell.ts` | reclassified | 0 | yes | b: its graph imports react-dom |
| `components/chat/composer/state/useMobileViewportPin.ts` | reclassified | 0 | yes | b: it calls React's useLayoutEffect, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/composer/state/usePendingComposerText.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/composer/state/useSessionDraftPublishing.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/composer/submit/buildOutgoingMessage.ts` | reclassified | 46 | yes | runs the same in QuickJS (46 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `components/chat/composer/ui/useAutoMachineTarget.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/composer/ui/useAutocompleteSelectionScroll.ts` | reclassified | 0 |  | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/composer/ui/usePlaceholderFitsOneLine.ts` | reclassified | 0 |  | b: it calls React's createElement, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/composer/ui/usePopupContainers.ts` | reclassified | 0 |  | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/composer/ui/useRevealOnOpen.ts` | reclassified | 0 |  | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/composerCodeHighlight.ts` | reclassified | 0 | yes | b: its graph imports @codemirror/lang-css, @codemirror/lang-html, @codemirror/lang-javascript, @codemirror/lang-json, @codemirror/lang-markdown, @codemirror/lang-python, @codemirror/language, @codemirror/language-data, @codemirror/legacy-modes/mode/shell, @lezer/highlight |
| `components/chat/fileReferenceParser.ts` | passed | 16 | yes |  |
| `components/chat/fileReferenceStat.ts` | reclassified | 5 | yes | runs the same in QuickJS (5 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `components/chat/formDrafts.ts` | reclassified | 6 | yes | runs the same in QuickJS (6 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `components/chat/formsInChat.ts` | reclassified | 0 |  | no runnable test: the linked tests never load it (components/chat/FormsInChat.test.tsx: the test file is JSX) |
| `components/chat/hooks/chatQuoteHighlightStore.ts` | reclassified | 0 |  | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/hooks/useChatTimelineController.ts` | reclassified | 0 | yes | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/hooks/useChatTurnNavigation.ts` | reclassified | 0 |  | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/hooks/useStreamingTextThrottle.ts` | reclassified | 0 |  | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/hooks/useTurnRecords.ts` | reclassified | 0 | yes | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/inputHistory.ts` | reclassified | 10 | yes | runs the same in QuickJS (10 cases), but its runtime graph reaches stores/useInputHistoryStore.ts, which uses what only a browser has (no-DOM type check: TS7017: Element implicitly has an 'any' type because type 'typeof globalThis' has no index signature.) |
| `components/chat/lib/attachSyntheticContext.ts` | reclassified | 60 | yes | runs the same in QuickJS (60 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `components/chat/lib/messageDisplayNormalization.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `components/chat/lib/messagePreview.ts` | reclassified | 15 | yes | runs the same in QuickJS (15 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `components/chat/lib/promptNavigatorSearch.ts` | reclassified | 7 | yes | runs the same in QuickJS (7 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `components/chat/lib/promptPreviews.ts` | reclassified | 6 | yes | runs the same in QuickJS (6 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `components/chat/lib/runningActionsNote.ts` | reclassified | 7 | yes | runs the same in QuickJS (7 cases), but its runtime graph reaches lib/vscodeBootstrap.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `components/chat/lib/runningStep.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `components/chat/lib/runningSubagentRuns.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/lib/timelineRoles.ts` | passed | 14 | yes |  |
| `components/chat/lib/visualKit.ts` | reclassified | 0 | yes | no runnable test: components/chat/lib/visualKit.test.ts: graph: imports node:fs |
| `components/chat/markdown/MarkdownMediaContext.tsx` | reclassified | 0 | yes | b: its graph imports react-dom, react/jsx-dev-runtime |
| `components/chat/markdown/MarkdownPresentationContext.tsx` | reclassified | 0 |  | b: it calls React's useContext, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/markdown/bindMarkdownCopy.ts` | reclassified | 0 | yes | its own graph: bundle failed: Could not resolve: "../assets/icons/file-types/sprite.svg?url" |
| `components/chat/markdown/fileDownloadLink.ts` | passed | 2 |  |  |
| `components/chat/markdown/frontmatter.ts` | reclassified | 0 |  | b: its graph imports yaml |
| `components/chat/markdown/guestLinkClick.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/markdown/hastProperty.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `components/chat/markdown/highlightedCode.ts` | reclassified | 0 | yes | b: its graph imports @pierre/highlights |
| `components/chat/markdown/highlightsEngine.ts` | reclassified | 0 | yes | b: its graph imports @pierre/highlights |
| `components/chat/markdown/markdown-media-context.ts` | reclassified | 0 | yes | b: its graph imports react-dom |
| `components/chat/markdown/markdownCodeHighlighter.ts` | reclassified | 0 | yes | b: its graph imports @pierre/highlights |
| `components/chat/markdown/markdownCodeSource.ts` | reclassified | 0 | yes | its own graph: bundle failed: Could not resolve: "../assets/icons/file-types/sprite.svg?url" |
| `components/chat/markdown/markdownComponents.ts` | reclassified | 0 | yes | its own graph: bundle failed: Could not resolve: "../assets/icons/file-types/sprite.svg?url" |
| `components/chat/markdown/markdownFileReferences.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime, sonner |
| `components/chat/markdown/markdownImageAssets.ts` | reclassified | 0 | yes | no runnable test: components/chat/markdown/markdownImageAssets.test.ts: load-error: Unsupported: unsupported in the shared-ts runner: mock.module |
| `components/chat/markdown/markdownLinkActions.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/markdown/markdownSuggestion.ts` | passed | 3 |  |  |
| `components/chat/markdown/markdownWindow.ts` | reclassified | 0 |  | b: its graph imports react-dom |
| `components/chat/markdown/mathBlocks.ts` | reclassified | 0 |  | b: its graph imports streamdown |
| `components/chat/markdown/mermaidRenderers.ts` | reclassified | 0 | yes | b: its graph imports beautiful-mermaid |
| `components/chat/markdown/mermaidViewer.ts` | reclassified | 0 |  | no runnable test: components/chat/markdown/mermaidViewer.test.ts: graph: imports happy-dom |
| `components/chat/markdown/rehypeMarkdownPolicy.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `components/chat/markdown/remarkEmojiShortcodes.ts` | reclassified | 0 | yes | b: lib/emoji/shortcodes.ts calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/markdown/remarkGuestLinks.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `components/chat/markdown/remarkRepositoryReferences.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `components/chat/markdown/replyTerminal.ts` | reclassified | 4 | yes | runs the same in QuickJS (4 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `components/chat/markdown/selectionMarkdown.ts` | reclassified | 0 | yes | its own graph: bundle failed: Could not resolve: "../assets/icons/file-types/sprite.svg?url" |
| `components/chat/markdown/streamdownCode.ts` | reclassified | 0 | yes | b: its graph imports @pierre/highlights |
| `components/chat/markdown/streamdownGfm.ts` | reclassified | 0 |  | b: its graph imports streamdown |
| `components/chat/markdown/streamdownPlugins.ts` | reclassified | 0 | yes | b: its graph imports @streamdown/cjk, @streamdown/math, rehype-sanitize, streamdown |
| `components/chat/markdown/useReplyCommand.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/markdownRendererLoader.ts` | reclassified | 0 | yes | its own graph: bundle failed: Could not resolve: "../assets/icons/file-types/sprite.svg?url" |
| `components/chat/messageAttachmentGrid.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `components/chat/messageSelection/selectableUnits.ts` | reclassified | 0 | yes | no runnable test: components/chat/messageSelection/selectableUnits.test.ts: graph: bundle failed: Could not resolve: "../assets/icons/file-types/sprite.svg?url" |
| `components/chat/messageSelection/selectionExport.ts` | reclassified | 0 | yes | its own graph: bundle failed: Could not resolve: "../assets/icons/file-types/sprite.svg?url" |
| `components/chat/messageSelection/selectionMarkdown.ts` | reclassified | 0 |  | b: its graph imports streamdown |
| `components/chat/messageSelection/useMessageSelectionClicks.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/messageSelection/useMessageSelectionEntry.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/modelControlsFormat.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime |
| `components/chat/pinnedComposerSelection.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/search/chatSearchHighlight.ts` | reclassified | 0 | yes | no runnable test: components/chat/search/chatSearchHighlight.test.ts: graph: imports happy-dom |
| `components/chat/search/reasoningReveal.ts` | reclassified | 0 |  | b: it calls React's useSyncExternalStore, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/search/searchMatchNavigation.ts` | reclassified | 0 | yes | no runnable test: the linked tests never load it (components/chat/search/searchMatchNavigation.test.tsx: the test file is JSX) |
| `components/chat/sessionMentionResults.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/sessionRecordModel.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `components/chat/sharePages/received/addReceivedPageToChat.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/sharePages/received/answerReview.ts` | passed | 9 | yes |  |
| `components/chat/sharePages/received/openReceivedPage.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/sharePages/received/pageText.ts` | reclassified | 0 |  | no runnable test: components/chat/sharePages/received/pageText.test.ts: graph: imports happy-dom |
| `components/chat/sharePages/received/receivedPageDocument.ts` | reclassified | 0 |  | no runnable test: components/chat/sharePages/received/receivedPageDocument.test.ts: graph: imports happy-dom |
| `components/chat/sharePages/received/receivedPagesStore.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/sharePages/received/takeShareLink.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/sharePages/received/useReceivedPage.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/sharePages/received/useReceivedPageText.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/sharePages/recipientTime.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime |
| `components/chat/sharePages/shareDocument.ts` | failed | 0 | yes | components/chat/sharePages/shareDocument.test.ts: QuickJS: 6 of 8 cases differ; a shared html page > carries both default themes and its ready classes, and reaches for nothing outside itself: failed: TypeError: the Function constructor is disabled: nsh runs no code from strings (development builds allow it) |
| `components/chat/sharePages/sharedPagesShown.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/sharePages/useSharePageGroup.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/sharePages/waitingAnswersStore.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/skillAutocompleteItems.ts` | reclassified | 0 | yes | b: it calls localeCompare, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/subagents/panel.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/subagents/subagentTask.ts` | passed | 3 | yes |  |
| `components/chat/timeline/LiveTailSource.tsx` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/timeline/foldMotion.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `components/chat/timeline/rowShift.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `components/chat/timeline/timelineMetrics.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `components/chat/timeline/turnMessageRows.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `components/chat/timeline/useDisplayMessages.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/timeline/useLiveRowEntry.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/timeline/useMessageListHandle.ts` | reclassified | 0 | yes | b: its graph imports streamdown |
| `components/chat/timeline/useNavigationSettle.ts` | reclassified | 0 |  | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/timeline/useStableEvent.ts` | reclassified | 0 |  | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/timeline/useSupersededTurns.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/timeline/useTimelineRowIndexes.ts` | reclassified | 0 | yes | b: its graph imports streamdown |
| `components/chat/timeline/useTimelineRows.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner, streamdown |
| `components/chat/timeline/useTurnExpansion.ts` | reclassified | 0 | yes | b: its graph imports streamdown |
| `components/chat/timeline/useUserSendAnimation.ts` | reclassified | 0 | yes | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/uiBlocks/answer.ts` | passed | 15 |  |  |
| `components/chat/uiBlocks/blockForm.ts` | reclassified | 0 |  | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/uiBlocks/catalog.ts` | passed | 74 |  |  |
| `components/chat/uiBlocks/generate-guidance.ts` | reclassified | 0 |  | b: its graph imports node:fs, node:url |
| `components/chat/uiBlocks/guidance.ts` | reclassified | 0 |  | no runnable test: components/chat/uiBlocks/guidance.test.ts: graph: imports node:url |
| `components/chat/uiBlocks/guidanceModule.ts` | reclassified | 0 |  | b: its graph imports node:url |
| `components/chat/uiBlocks/replyAnswer.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/uiBlocks/taggedBlocks.ts` | passed | 20 |  |  |
| `components/chat/uiBlocks/useBlockDelivery.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/uiBlocks/useExtensionBlocks.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `components/chat/uiBlocks/useUiBlockComponent.ts` | reclassified | 0 | yes | its own graph: bundle failed: Could not resolve: "../assets/icons/file-types/sprite.svg?url" |
| `components/chat/useChatSurfaceMode.ts` | reclassified | 0 |  | b: it calls React's useContext, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/useConnectProviderAction.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/useDraftHeading.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/useDraftStarters.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @dnd-kit/sortable, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/useMobileAutocompleteMaxHeight.ts` | reclassified | 0 |  | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/useOpenChatLink.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/usePinnedSessionDirectory.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/useShownSessionSelection.ts` | reclassified | 0 | yes | b: it calls React's useDeferredValue, which QuickJS answers differently or NSH's React shim does not run |
| `components/chat/workflows/workflowAgentTrail.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/workflows/workflowRunLabels.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/chat/workflows/workflowRunPresentation.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/comments/useCommentFieldPicker.tsx` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react-dom, react/jsx-dev-runtime, sonner |
| `components/inline-picker/placement.ts` | reclassified | 0 | yes | no runnable test: components/inline-picker/placement.test.ts: graph: imports happy-dom |
| `components/references/useAttachReferences.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/ui/popup-side.ts` | reclassified | 0 |  | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/ui/useScrollShadow.ts` | reclassified | 0 | yes | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useActiveTurnSpy.ts` | reclassified | 0 | yes | b: it calls React's useEffect, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useAnnotationScreenshots.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useAssistantStatus.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useAutoReadAloud.ts` | reclassified | 0 | yes | b: its graph imports @capacitor/app |
| `hooks/useBackgroundSessionWork.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useBtwTranscriptFollow.ts` | reclassified | 0 | yes | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useChatMessagePresentation.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useChatSearchDirectory.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useChatTableOverflow.ts` | reclassified | 0 | yes | b: it calls React's useLayoutEffect, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useChatTimelineScroll.ts` | reclassified | 0 | yes | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useComposerRecordingPublication.ts` | reclassified | 0 | yes | b: it calls React's useContext, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useDesktopTranscriptRetention.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useDictation.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useDraftProjectPickerOwner.ts` | reclassified | 0 | yes | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useDropSettledFormDrafts.ts` | reclassified | 0 | yes | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useFittingLabels.ts` | reclassified | 0 |  | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useFoldMotion.ts` | reclassified | 0 | yes | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useGuestScopeSync.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useHeldQueuedSendRestore.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useIsTextTruncated.ts` | reclassified | 0 |  | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useMarkdownCodeHighlight.ts` | reclassified | 0 | yes | its own graph: bundle failed: Could not resolve: "../assets/icons/file-types/sprite.svg?url" |
| `hooks/useMarkdownContentDom.ts` | reclassified | 0 | yes | its own graph: bundle failed: Could not resolve: "../assets/icons/file-types/sprite.svg?url" |
| `hooks/useMarkdownCopyFeedback.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useMarkdownFileLink.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime, sonner |
| `hooks/useMarkdownRendererToolPopup.ts` | reclassified | 0 |  | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useMarkdownTableMeasurement.ts` | reclassified | 0 |  | b: it calls React's useLayoutEffect, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useMessageSelectionLifetime.ts` | reclassified | 0 | yes | b: it calls React's useEffect, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useOpenWhenReady.ts` | reclassified | 0 |  | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useOverlayContainer.ts` | reclassified | 0 | yes | b: it calls React's useContext, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useParentSessionBack.ts` | reclassified | 0 |  | b: it calls React's useLayoutEffect, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/usePendingDraftDictation.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/usePendingSharedDraftContent.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/usePermissionModesLock.ts` | reclassified | 0 | yes | b: it calls React's useEffect, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useQueueActionScope.ts` | reclassified | 0 |  | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useReplyDraftPersistence.ts` | reclassified | 0 |  | b: it calls React's useLayoutEffect, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useReplyJumpTarget.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useRetryModelPick.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useScrollHoverPause.ts` | reclassified | 0 | yes | b: it calls React's useEffect, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useSendWhenSpaceReady.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useSessionActivity.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useSessionAssist.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useSettledCodeLines.ts` | reclassified | 0 |  | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useSharedPagesFeeds.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useShownAfter.ts` | reclassified | 0 |  | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useSurfaceAttention.ts` | reclassified | 0 | yes | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useTranscriptList.ts` | reclassified | 0 | yes | its own graph: bundle failed: Could not resolve: "../assets/icons/file-types/sprite.svg?url" |
| `hooks/useTranscriptSelectionHold.ts` | reclassified | 0 |  | b: it calls React's useEffect, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useTurnEndArrival.ts` | reclassified | 0 | yes | b: it calls React's useEffect, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useUnconfirmedSendRecovery.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useVirtualRows.ts` | reclassified | 0 | yes | b: its graph imports @tanstack/react-virtual |
| `hooks/useWidthAtLeast.ts` | reclassified | 0 |  | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `lib/account/phonePages.ts` | failed | 0 | yes | lib/account/phonePages.test.ts: QuickJS: 1 of 11 cases differ; pages to the phone's own account > answers through the relay with a reply the sender can open, once: failed: Error: The "base64url" encoding is not supported |
| `lib/account/phonePagesNative.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/btw.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/codemirror/caretBlink.ts` | reclassified | 0 |  | b: its graph imports @codemirror/view |
| `lib/cycleThinkingVariant.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/dictation/composerRecording.ts` | reclassified | 0 |  | b: it calls React's useContext, which QuickJS answers differently or NSH's React shim does not run |
| `lib/dictation/dictation-client.ts` | reclassified | 0 | yes | b: its graph imports @capacitor/core |
| `lib/dictation/dictation-stream-sender.ts` | passed | 8 |  |  |
| `lib/draftAttachmentNames.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `lib/emoji/shortcodes.ts` | reclassified | 0 |  | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `lib/guests/install-link.ts` | passed | 2 |  |  |
| `lib/guests/mentions.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `lib/guests/open-commit.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/guests/run-command.ts` | reclassified | 0 |  | no runnable test: the linked tests never load it (components/layout/GuestHosts.test.tsx: the test file is JSX) |
| `lib/messages/autoReadClaims.ts` | reclassified | 0 |  | no runnable test: lib/messages/autoReadClaims.test.ts: graph: imports happy-dom |
| `lib/opencode/skill-load-error.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/received-pages/api.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/received-pages/link.ts` | reclassified | 0 |  | no runnable test: components/chat/sharePages/received/pageText.test.ts: graph: imports happy-dom |
| `lib/share-pages/api.ts` | reclassified | 2 | yes | runs the same in QuickJS (2 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/shiki/zedThemeFromAppTheme.ts` | reclassified | 0 |  | no runnable test: lib/shiki/zedThemeFromAppTheme.test.ts: graph: imports @pierre/highlights |
| `lib/spaces/composer-space-model.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/spaces/parallel-run-place.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/spaces/space-model-access.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/spaces/space-send.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/spaces/useComposerFollowsSpace.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/startupContentSignal.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `lib/startupTrace.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `lib/swallowGestureClick.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `lib/timing/runNextTask.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `lib/trackers/sessionStatus.ts` | reclassified | 5 | yes | runs the same in QuickJS (5 cases), but it uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/unconfirmedSends.ts` | reclassified | 0 | yes | no runnable test: lib/unconfirmedSends.test.ts: load-error: ResolveMessage: Cannot find module './unconfirmedSends?without-web-locks=1796912389886' imported from /tmp/shared-ts-wBTC86/out/entry.js |
| `lib/workflows/args.ts` | passed | 6 |  |  |
| `lib/workflows/navigation.ts` | passed | 6 |  |  |
| `lib/workflows/newWorkflow.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/workflows/project.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/workflows/runDetail.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/workflows/runOwners.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/workflows/saved.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `share-document/authoredAnswers.ts` | reclassified | 0 |  | no runnable test: the linked tests never load it (share-document/AuthoredSharePage.test.tsx: the test file is JSX) |
| `share-document/page.ts` | failed | 0 |  | components/chat/sharePages/shareDocument.test.ts: QuickJS: 6 of 8 cases differ; a shared html page > carries both default themes and its ready classes, and reaches for nothing outside itself: failed: TypeError: the Function constructor is disabled: nsh runs no code from strings (development builds allow it) |
| `share-document/protocol.ts` | passed | 3 |  |  |
| `stores/messageQueueAttachments.ts` | reclassified | 0 | yes | b: its graph imports heic2any |
| `stores/useHeldQueuedSendStore.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/attachment-files.ts` | reclassified | 0 |  | b: its graph imports heic2any |
| `sync/child-store.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/draft-folder-target.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/extension-waits-sync.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/form-recovery.ts` | passed | 5 | yes |  |
| `sync/form-request-error.ts` | reclassified | 0 | yes | no runnable test: sync/form-request-error.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/live-session-hooks.ts` | reclassified | 0 | yes | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `sync/model-attachment-paths.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/opencode-startup-gate.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/pr-watch-sync.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/prompt-take-back.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/reply-commands.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/revert-bar-visibility.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `sync/session-load-performance.ts` | reclassified | 0 |  | no runnable test: sync/session-message-loader.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/session-selection.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/transcript-cache-sync.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/user-message-resume.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/sections/account/storage/storageStatusText.ts` | reclassified | 0 |  | b: it calls toLocaleString, which QuickJS answers differently or NSH's React shim does not run |
| `components/sections/classification/classification-target.ts` | reclassified | 0 | yes | b: it calls React's useContext, which QuickJS answers differently or NSH's React shim does not run |
| `components/sections/classification/classifierSources.ts` | reclassified | 0 | yes | b: lib/i18n/useI18n.ts calls React's useContext, which QuickJS answers differently or NSH's React shim does not run |
| `components/sections/extensions/approveExtension.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/sections/extensions/useInstallFolders.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime, sonner |
| `components/sections/integrations/catalogExtensions.ts` | passed | 3 | yes |  |
| `components/sections/machines/machine-error.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `components/sections/machines/machine-row-text.ts` | failed | 0 | yes | components/sections/machines/machine-row-text.test.ts: QuickJS: 1 of 1 cases differ; offers LAN addresses without assuming where the browser can route: failed: AssertionError: expected false to be true |
| `components/sections/machines/useAccountWindows.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/sections/mcp/mcpImport.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/sections/mcp/useMcpOAuthIntegration.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/sections/openchamber/chatSettingsTabs.ts` | reclassified | 0 |  | no runnable test: components/sections/openchamber/chatSettingsTabs.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/sections/openchamber/desktopRestartDrafts.ts` | reclassified | 0 | yes | b: its graph imports @capacitor/app, heic2any |
| `components/sections/openchamber/sourceControlProviderSettings.ts` | reclassified | 0 | yes | no runnable test: the linked tests never load it (components/sections/integrations/SourceControlProviderCard.test.tsx: the test file is JSX) |
| `components/sections/openchamber/themeVariantTab.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `components/sections/openchamber/useDesktopQuakeMode.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/sections/openchamber/useProjectWorktrees.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/sections/openchamber/useSavedTunnelLoad.ts` | reclassified | 0 |  | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/sections/openchamber/voicePreviewAudio.ts` | reclassified | 3 |  | runs the same in QuickJS (3 cases), but it uses what only a browser has (no-DOM type check: TS2812: Property 'onended' does not exist on type 'HTMLAudioElement'. Try changing the 'lib' compiler option to include 'dom'.) |
| `components/sections/plugins/index.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/checkbox, @base-ui/react/context-menu, @base-ui/react/dialog, @base-ui/react/direction-provider, @base-ui/react/menu, @base-ui/react/popover, @base-ui/react/select, @base-ui/react/switch, @base-ui/react/tooltip, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @dnd-kit/core, @dnd-kit/sortable, @dnd-kit/utilities, @opencode/client, @tanstack/react-virtual, cmdk, heic2any, react-dom, react/jsx-dev-runtime, sonner |
| `components/sections/plugins/pluginLoadState.ts` | passed | 10 |  |  |
| `components/sections/plugins/usePluginRuntimeStatus.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/sections/projects/projectSettingsTabs.ts` | reclassified | 0 |  | no runnable test: components/sections/projects/projectSettingsTabs.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/sections/projects/useProjectIdentityAutoSave.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime, sonner |
| `components/sections/projects/useProjectIdentityForm.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/sections/projects/useProjectSetup.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/sections/providers/connectableProviders.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/sections/providers/custom-provider-form.ts` | passed | 59 |  |  |
| `components/sections/providers/custom-provider-persistence.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/sections/providers/discovered-model.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `components/sections/providers/machine-model-fields.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `components/sections/providers/provider-creation-attempt.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `components/sections/providers/provider-key-writes.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/sections/providers/provider-oauth.ts` | reclassified | 19 | yes | runs the same in QuickJS (19 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `components/sections/providers/providerAuth.ts` | reclassified | 32 | yes | runs the same in QuickJS (32 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `components/sections/providers/providerPolicy.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/sections/providers/providerSource.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `components/sections/providers/stored-provider-entry.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `components/sections/providers/useLocalProviderLogoPlan.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime, sonner |
| `components/sections/providers/useProviderAccountRenewal.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/sections/providers/useProviderIntegrations.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/sections/remote-instances/desktopWindowControls.ts` | reclassified | 1 | yes | runs the same in QuickJS (1 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `components/sections/remote-instances/pairingTransport.ts` | passed | 1 |  |  |
| `components/sections/remote-instances/useDeviceClientAuth.ts` | reclassified | 0 | yes | b: hooks/useRuntimeAPIs.ts calls React's useContext, which QuickJS answers differently or NSH's React shim does not run |
| `components/sections/shared/SettingsAutosave.tsx` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime, sonner |
| `components/sections/shared/settingsChip.styles.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `components/sections/shared/settingsScrollbarClearance.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `components/sections/shared/useIntegrationPolicyBlock.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/sections/skills/catalog/catalogSettings.ts` | reclassified | 0 | yes | b: its graph imports @capacitor/app, heic2any |
| `components/sections/skills/catalog/settingsCatalogStore.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/sections/skills/openSkillSettings.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/sections/skills/useDraftFill.ts` | reclassified | 0 |  | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `components/sections/skills/useSupportingFileDialog.ts` | reclassified | 0 |  | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/sections/snippets/useConfirmSnippetReplacement.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/dialog, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/views/settings-detail-history.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `components/views/settingsOverlayContainer.ts` | reclassified | 0 |  | no runnable test: the linked tests never load it (components/desktop/DesktopHostSwitcher.test.tsx: the test file is JSX) |
| `hooks/useAccountConsentRequest.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useAccountKeysReady.ts` | reclassified | 0 |  | b: it calls React's useEffect, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useAccountMachineSource.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useAccountStorage.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useAgentSlots.ts` | reclassified | 0 | yes | b: its graph imports @capacitor/app, heic2any |
| `hooks/useAutoIncludesLocal.ts` | reclassified | 0 | yes | b: its graph imports @capacitor/app, heic2any |
| `hooks/useCustomServerAddress.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useCustomServerVoices.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useDesktopAutoUpdateSetting.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useDesktopServerService.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useEnrolmentFlows.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useEnrolmentLinkCheck.ts` | reclassified | 0 |  | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useExternalOpenCodePlugin.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useFallbackPrefill.ts` | reclassified | 0 | yes | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useHeavyRunQueue.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useKeyProviders.ts` | reclassified | 0 | yes | b: it calls React's useSyncExternalStore, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useLocalTTS.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useMachineAccess.ts` | reclassified | 0 | yes | b: its graph imports @capacitor/app, heic2any |
| `hooks/useMachineAccountJob.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useMachineProviderLogo.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useMachineSettingsSupport.ts` | reclassified | 0 | yes | b: it calls React's useSyncExternalStore, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useMachineUpdate.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime, sonner |
| `hooks/useManagedByText.ts` | reclassified | 0 | yes | b: lib/i18n/useI18n.ts calls React's useContext, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useMcpSavedOAuthReconnect.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useMcpSkillsSetting.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useOutboundProxySetting.ts` | reclassified | 0 | yes | b: its graph imports @capacitor/app, heic2any |
| `hooks/usePendingAccountLink.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `hooks/usePlanConflict.ts` | reclassified | 0 |  | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/usePluginPageStore.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/usePreviewDomain.ts` | reclassified | 0 | yes | b: its graph imports @capacitor/app, heic2any |
| `hooks/useProjectIdentity.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useProjectsFolderSetting.ts` | reclassified | 0 | yes | b: its graph imports @capacitor/app, heic2any |
| `hooks/usePushDeliveryLocalOnly.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/usePwaDetection.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useRefreshStaleWindows.ts` | reclassified | 0 |  | b: it calls React's useEffect, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useSharedOpenCodeService.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useSignInSuggestions.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useSourceControlAccountAdded.ts` | reclassified | 0 | yes | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useSyncRemovals.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useTrackerSignIn.ts` | reclassified | 0 | yes | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `lib/account/accountDevicesUrl.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `lib/account/signIns.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/disabledProviders.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `lib/environmentApi.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `lib/guests/browser-providers.ts` | passed | 31 |  |  |
| `lib/guests/oauth.ts` | reclassified | 3 | yes | runs the same in QuickJS (3 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/guests/opencode-plugin.ts` | reclassified | 3 | yes | runs the same in QuickJS (3 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/guests/source-url.ts` | passed | 3 |  |  |
| `lib/guests/tabs.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/guests/updates.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `lib/locations/machine-update.ts` | reclassified | 0 | yes | b: lib/device.ts calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `lib/notifications/channels.ts` | reclassified | 2 | yes | runs the same in QuickJS (2 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/pairingResponse.ts` | passed | 6 |  |  |
| `lib/projectIdentityApi.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `lib/responseStyle.ts` | reclassified | 0 | yes | b: its graph imports @capacitor/app, heic2any |
| `lib/routing/routingApi.ts` | reclassified | 7 | yes | runs the same in QuickJS (7 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/settings/appearanceLocale.ts` | reclassified | 0 | yes | b: its graph imports @capacitor/app, heic2any |
| `lib/settings/draft-guard.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `lib/settings/newSettings.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/settings/search-desktop-app.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `lib/settings/search-notifications.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `lib/settings/search-openchamber-tools.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `lib/settings/search-session-defaults.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/settings/search-voice.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/settings/search.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/sharedOpenCodeService.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `lib/theme/definition.ts` | passed | 29 |  |  |
| `lib/theme/importErrors.ts` | reclassified | 0 |  | no runnable test: lib/theme/vscode/import.test.ts: graph: imports @pierre/diffs, strip-json-comments |
| `lib/theme/themeInstallRequest.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `lib/theme/themePackage.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `lib/theme/vscode/adapter.ts` | reclassified | 26 |  | runs the same in QuickJS (26 cases), but it uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/theme/vscode/catalog.ts` | reclassified | 0 | yes | b: its graph imports strip-json-comments |
| `lib/theme/vscode/import.ts` | reclassified | 0 |  | b: its graph imports strip-json-comments |
| `lib/updateCheckError.ts` | reclassified | 4 | yes | runs the same in QuickJS (4 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/voice/browserVoiceService.ts` | reclassified | 3 |  | runs the same in QuickJS (3 cases), but it uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'navigator'.) |
| `lib/voice/keyProviders.ts` | reclassified | 2 | yes | runs the same in QuickJS (2 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/voice/readingAudioFocus/index.ts` | reclassified | 0 | yes | b: its graph imports @capacitor/core |
| `lib/voice/speechServerKey.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `lib/voiceKeysApi.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `stores/skillSwitch.ts` | reclassified | 5 | yes | runs the same in QuickJS (5 cases), but its runtime graph reaches lib/opencode/history-image.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'FileReader'.) |
| `stores/useDesktopSshStore.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `stores/useMagicPromptsStore.ts` | reclassified | 0 |  | no runnable test: the linked tests never load it (components/sections/magic-prompts/MagicPromptsPage.test.tsx: the test file is JSX) |
| `stores/useSmallModelStore.ts` | reclassified | 0 | yes | no runnable test: stores/useSmallModelStore.test.ts: graph: imports happy-dom |
| `stores/useTranscriptionPromptStore.ts` | reclassified | 0 | yes | no runnable test: hooks/useDictation.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, happy-dom, heic2any, react-dom/client, react/jsx-dev-runtime, sonner |
| `sync/session-retention.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/session-work-auto-done.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/references/listBackedReferences.ts` | reclassified | 0 |  | b: it calls localeCompare, which QuickJS answers differently or NSH's React shim does not run |
| `components/references/useRepositoryLabelReader.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/review/useChangeRequestReview.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/views/diffFileTree.ts` | reclassified | 0 |  | b: it calls localeCompare, which QuickJS answers differently or NSH's React shim does not run |
| `components/views/diffFind/findShortcutClaim.ts` | reclassified | 0 |  | no runnable test: components/views/diffFind/findShortcutClaim.test.ts: graph: imports happy-dom |
| `components/views/diffFind/useDiffFind.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/views/diffFind/useDiffFindSurface.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, @base-ui/react/tooltip, react/jsx-dev-runtime |
| `components/views/diffView/heldScroller.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `components/views/diffView/useChangedFileStepping.ts` | reclassified | 0 | yes | b: hooks/useKeybind.ts calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `components/views/diffView/useDiffReviewedFiles.ts` | reclassified | 0 | yes | b: its graph imports @pierre/diffs, react/jsx-dev-runtime |
| `components/views/diffView/useDiffViewComparisons.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, @pierre/diffs, heic2any, react/jsx-dev-runtime, sonner |
| `components/views/diffView/useDiffViewEditor.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, @pierre/diffs, react/jsx-dev-runtime, sonner |
| `components/views/diffView/useDiffViewFileSelection.ts` | reclassified | 0 | yes | b: it calls React's useEffect, which QuickJS answers differently or NSH's React shim does not run |
| `components/views/diffView/useDiffViewFind.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, @base-ui/react/tooltip, @pierre/diffs, react/jsx-dev-runtime |
| `components/views/diffView/useDiffViewNavigation.ts` | reclassified | 0 | yes | b: it calls React's useEffect, which QuickJS answers differently or NSH's React shim does not run |
| `components/views/diffView/useDiffViewRefresh.ts` | reclassified | 0 | yes | b: it calls React's useEffect, which QuickJS answers differently or NSH's React shim does not run |
| `components/views/diffView/useDiffViewScrollAlignment.ts` | reclassified | 0 | yes | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `components/views/diffView/useDiffViewStackedEntries.ts` | reclassified | 0 |  | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/views/diffView/useDiffViewStackedViewport.ts` | reclassified | 0 |  | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `components/views/diffView/useDiffViewTreeLayout.ts` | reclassified | 0 | yes | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `components/views/diffView/useDiffViewTurnNavigation.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/views/git/ProgressiveRows.tsx` | reclassified | 0 | yes | b: its graph imports react/jsx-dev-runtime |
| `components/views/git/branchIntegration.ts` | reclassified | 4 | yes | runs the same in QuickJS (4 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `components/views/git/changeIdPreflight.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/views/git/changesTree.ts` | reclassified | 0 |  | b: it calls localeCompare, which QuickJS answers differently or NSH's React shim does not run |
| `components/views/git/checkRunState.ts` | reclassified | 0 |  | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/views/git/contributorDestination.ts` | reclassified | 0 | yes | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `components/views/git/detectedUpstreamRepo.ts` | passed | 3 | yes |  |
| `components/views/git/gitAuthors.ts` | passed | 6 | yes |  |
| `components/views/git/mergeMethodPreference.ts` | reclassified | 5 |  | runs the same in QuickJS (5 cases), but it uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'localStorage'.) |
| `components/views/git/pullRequestFilter.ts` | reclassified | 0 | yes | b: it calls localeCompare, which QuickJS answers differently or NSH's React shim does not run |
| `components/views/git/recentBranches.ts` | reclassified | 2 | yes | runs the same in QuickJS (2 cases), but it uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'localStorage'.) |
| `components/views/git/retryStash.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `components/views/git/useCommitBox.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/views/git/useCommitCelebration.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime, sonner |
| `components/views/git/useGitCleanLine.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/views/git/useGitOperationRecovery.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime, sonner |
| `components/views/git/useGitPanelRepositories.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, @pierre/diffs, react/jsx-dev-runtime, sonner |
| `components/views/git/useGitPublishChooser.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/dialog, @base-ui/react/direction-provider, react/jsx-dev-runtime |
| `components/views/git/useIntegrateConflicts.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/views/git/useLinesOwed.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime, sonner |
| `components/views/git/useRepositoryChangeGroups.ts` | reclassified | 0 | yes | b: its graph imports @pierre/diffs, react/jsx-dev-runtime |
| `components/views/git/useReviewScopeDiffNavigation.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, @base-ui/react/tooltip, @pierre/diffs, react/jsx-dev-runtime |
| `components/views/git/useScrollToSection.ts` | reclassified | 0 | yes | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `components/views/git/useTurnChipNavigation.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/views/git/useUnifiedGitPanel.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/views/git/useWorkingChangeActions.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, @pierre/diffs, react/jsx-dev-runtime, sonner |
| `components/views/git/useWorkingDiffFreshness.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/views/git/useWorkingDiffNavigation.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, @base-ui/react/tooltip, @pierre/diffs, react/jsx-dev-runtime |
| `components/views/git/useWorkingFocus.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime, sonner |
| `components/views/git/useWorkingReviewedFiles.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, @pierre/diffs, react/jsx-dev-runtime, sonner |
| `components/views/pierreDiff/contextExpansion.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `components/views/pierreDiff/diffDom.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `components/views/pierreDiff/findHighlights.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `components/views/pierreDiff/sharedVirtualizer.ts` | reclassified | 0 |  | b: its graph imports @pierre/diffs |
| `components/views/pierreDiff/useContextExpansion.ts` | reclassified | 0 |  | b: it calls React's useEffect, which QuickJS answers differently or NSH's React shim does not run |
| `components/views/pierreDiff/useDiffAnnotations.ts` | reclassified | 0 | yes | its own graph: bundle failed: Could not resolve: "../assets/icons/file-types/sprite.svg?url" |
| `components/views/pierreDiff/useDiffComments.ts` | reclassified | 0 | yes | its own graph: bundle failed: Could not resolve: "../assets/icons/file-types/sprite.svg?url" |
| `components/views/pierreDiff/useDiffInstance.ts` | reclassified | 0 | yes | b: its graph imports @pierre/diffs |
| `components/views/pierreDiff/useDiffScrollToLine.ts` | reclassified | 0 | yes | b: its graph imports @pierre/diffs |
| `components/views/pierreDiff/useDiffSwapAfterHighlight.ts` | reclassified | 0 |  | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/views/pierreDiff/useDiffThemeVars.ts` | reclassified | 0 |  | b: it calls React's useLayoutEffect, which QuickJS answers differently or NSH's React shim does not run |
| `components/views/pierreDiff/useFindHighlights.ts` | reclassified | 0 | yes | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `components/views/pierreDiff/useHunkActionTargets.ts` | reclassified | 0 |  | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/views/pierreDiff/useLineSelectionGestures.ts` | reclassified | 0 | yes | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `components/views/walkthrough/useWalkthroughBlockedText.ts` | reclassified | 0 | yes | b: lib/i18n/useI18n.ts calls React's useContext, which QuickJS answers differently or NSH's React shim does not run |
| `components/views/walkthrough/useWalkthroughFind.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, @base-ui/react/tooltip, @pierre/diffs, react/jsx-dev-runtime |
| `components/views/walkthrough/useWalkthroughReview.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/views/walkthrough/useWalkthroughReviewedFiles.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime, sonner |
| `components/views/walkthrough/useWalkthroughStageProgress.ts` | reclassified | 0 |  | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/views/walkthrough/walkthroughAction.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `components/views/walkthrough/walkthroughFind.ts` | reclassified | 0 | yes | b: its graph imports @pierre/diffs |
| `hooks/useAvatarImage.ts` | reclassified | 0 |  | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useCommitComparison.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime, sonner |
| `hooks/useDetectedWorktreeRoot.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useGitmojiList.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useIntersectionRows.ts` | reclassified | 0 |  | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useOpenSourceControlSettings.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `hooks/useReadingAnchor.ts` | reclassified | 0 |  | b: it calls React's useEffect, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useRevealOnExpand.ts` | reclassified | 0 |  | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useReviewedFiles.ts` | reclassified | 0 | yes | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useRowLimitAfterSettle.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useSelectedTurnDiff.ts` | reclassified | 0 |  | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useSettledFlag.ts` | reclassified | 0 | yes | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useStableCallback.ts` | reclassified | 0 |  | b: hooks/useLatestRef.ts calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useStackedLiveRows.ts` | reclassified | 0 |  | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useToolbarStep.ts` | reclassified | 0 |  | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `lib/diff/pullRequestDiff.ts` | reclassified | 0 | yes | b: its graph imports @pierre/diffs |
| `lib/git-status/batch.ts` | reclassified | 1 | yes | runs the same in QuickJS (1 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/git/integrateWorktreeCommits.ts` | reclassified | 0 | yes | no runnable test: the linked tests never load it (components/views/git/IntegrateConflictCard.test.tsx: the test file is JSX) |
| `lib/gitApi.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/gitApiHttp.ts` | failed | 0 | yes | lib/gitApiHttp.test.ts: QuickJS: 7 of 76 cases differ; gitApiHttp network operations > rejects a stale-runtime completion without invalidating the active runtime cache: failed: TypeError: Invalid URL: /api/git/status?directory=%2Frepo-runtime-scope |
| `lib/gitDirectories.ts` | failed | 0 | yes | lib/gitApiHttp.test.ts: QuickJS: 7 of 76 cases differ; gitApiHttp network operations > rejects a stale-runtime completion without invalidating the active runtime cache: failed: TypeError: Invalid URL: /api/git/status?directory=%2Frepo-runtime-scope |
| `lib/gitNetworkEndpoint.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `lib/gitRemoteRefRefresh.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `lib/gitUpstreamPaths.ts` | reclassified | 1 | yes | runs the same in QuickJS (1 cases), but its runtime graph reaches lib/vscodeBootstrap.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/longPress.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `lib/smallModelRequest.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime, sonner |
| `lib/source-control/applyIdentity.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime, sonner |
| `lib/source-control/changeRequestReference.ts` | passed | 2 |  |  |
| `lib/source-control/git-operation-recovery.ts` | reclassified | 0 | yes | no runnable test: components/views/git/useGitOperationRecovery.test.ts: graph: imports @base-ui/react/direction-provider, react-dom/client, react/jsx-dev-runtime, sonner |
| `lib/source-control/identity.ts` | passed | 64 |  |  |
| `lib/source-control/issueReference.ts` | passed | 4 |  |  |
| `lib/source-control/privateNetworkHost.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `lib/source-control/providers/descriptor.ts` | passed | 29 |  |  |
| `lib/source-control/providers/registry.ts` | reclassified | 29 | yes | runs the same in QuickJS (29 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/source-control/providers/runtimeList.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `lib/source-control/providers/urlMatchers.ts` | passed | 14 |  |  |
| `lib/source-control/repository-binding.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime, sonner |
| `lib/source-control/repositoryFilterMemory.ts` | failed | 0 |  | lib/source-control/repositoryFilterMemory.test.ts: QuickJS: the test did not end in 30 s |
| `lib/source-control/repositoryLinks.ts` | passed | 3 |  |  |
| `lib/source-control/repositoryProject.ts` | failed | 0 |  | lib/source-control/repositoryFilterMemory.test.ts: QuickJS: the test did not end in 30 s |
| `lib/source-control/repositoryProviderMemory.ts` | reclassified | 0 | yes | no runnable test: the linked tests never load it (lib/source-control/repositoryProviderMemory.test.ts: ran) |
| `lib/source-control/repositoryUrl.ts` | passed | 16 |  |  |
| `lib/source-control/repositoryUrlMatcher.ts` | reclassified | 92 | yes | runs the same in QuickJS (92 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/spaces/useGitPanelInSpace.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/walkthrough/export.ts` | reclassified | 0 | yes | no runnable test: lib/walkthrough/export.test.ts: graph: imports remark-gfm |
| `stores/useReviewedFilesStore.ts` | reclassified | 6 | yes | runs the same in QuickJS (6 cases), but it uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `components/code/useHighlightedLines.ts` | reclassified | 0 | yes | b: its graph imports @pierre/highlights |
| `components/comments/useLockedQuoteComment.ts` | reclassified | 0 |  | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/diagram/index.ts` | reclassified | 0 | yes | b: its graph imports react-drawio, react/jsx-dev-runtime |
| `components/layout/usePanelItem.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/views/files/createWorkspaceFile.ts` | passed | 2 | yes |  |
| `components/views/files/imageNeighbors.ts` | passed | 3 | yes |  |
| `components/views/files/moveWorkspacePath.ts` | reclassified | 3 | yes | runs the same in QuickJS (3 cases), but its runtime graph reaches lib/contextWindow/role.ts, which uses what only a browser has (no-DOM type check: TS7017: Element implicitly has an 'any' type because type 'typeof globalThis' has no index signature.) |
| `components/views/files/openChangedFileWithoutRepository.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/views/files/openFileContentSearchMatch.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime, sonner |
| `components/views/files/previews/dataFiles.ts` | reclassified | 0 |  | b: its graph imports hyparquet, hyparquet-compressors, sql.js/dist/sql-wasm-browser.js, sql.js/dist/sql-wasm-browser.wasm?url |
| `components/views/files/previews/document.worker.ts` | reclassified | 0 | yes | b: its graph imports @ironcalc/wasm, @ironcalc/wasm/wasm_bg.wasm?url, hyparquet, hyparquet-compressors, sql.js/dist/sql-wasm-browser.js, sql.js/dist/sql-wasm-browser.wasm?url |
| `components/views/files/previews/documentClient.ts` | reclassified | 0 | yes | b: its graph imports @ironcalc/wasm, @ironcalc/wasm/wasm_bg.wasm?url, hyparquet, hyparquet-compressors, sql.js/dist/sql-wasm-browser.js, sql.js/dist/sql-wasm-browser.wasm?url |
| `components/views/files/previews/documentExport.ts` | reclassified | 0 | yes | b: its graph imports remark-gfm |
| `components/views/files/previews/documentHost.ts` | reclassified | 0 | yes | b: its graph imports @ironcalc/wasm, @ironcalc/wasm/wasm_bg.wasm?url, hyparquet, hyparquet-compressors, sql.js/dist/sql-wasm-browser.js, sql.js/dist/sql-wasm-browser.wasm?url |
| `components/views/files/previews/officeDocument.ts` | reclassified | 0 | yes | b: its graph imports @ironcalc/wasm, @ironcalc/wasm/wasm_bg.wasm?url, @jvmr/pptx-to-html, docx-preview, hyparquet, hyparquet-compressors, sql.js/dist/sql-wasm-browser.js, sql.js/dist/sql-wasm-browser.wasm?url |
| `components/views/files/previews/officeFrame.ts` | reclassified | 0 | yes | no runnable test: components/views/files/previews/officeFrame.test.ts: graph: imports happy-dom |
| `components/views/files/previews/pdfjs.ts` | reclassified | 0 |  | b: its graph imports pdfjs-dist/legacy/build/pdf.mjs, pdfjs-dist/legacy/build/pdf.worker.min.mjs?url |
| `components/views/files/previews/tableCells.ts` | reclassified | 0 |  | b: it calls Intl, which QuickJS answers differently or NSH's React shim does not run |
| `components/views/files/previews/tableChart.ts` | reclassified | 0 |  | b: components/views/files/previews/tableCells.ts calls Intl, which QuickJS answers differently or NSH's React shim does not run |
| `components/views/files/previews/useMarkdownLocalAssets.ts` | reclassified | 0 | yes | b: its graph imports react-dom |
| `components/views/files/previews/workbook/formulaEngine.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `components/views/files/previews/workbook/ironcalc.ts` | reclassified | 0 |  | b: its graph imports @ironcalc/wasm, @ironcalc/wasm/wasm_bg.wasm?url |
| `components/views/files/previews/workbook/odsDocument.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `components/views/files/previews/workbook/rezip.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `components/views/files/previews/workbook/workbookDiff.ts` | passed | 3 | yes |  |
| `components/views/files/previews/workbook/workbookSession.ts` | reclassified | 0 | yes | no runnable test: components/views/files/previews/documentExport.test.ts: graph: imports remark-gfm |
| `components/views/files/previews/workbook/xlsxDocument.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `components/views/files/useFileContentSearch.ts` | reclassified | 0 |  | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/views/files/useFileTreeChanges.ts` | reclassified | 0 | yes | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `components/views/files/useFileTreeDisclosure.ts` | reclassified | 0 | yes | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `components/views/files/useHtmlPreviewAnnotation.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/views/files/useHtmlPreviewUrl.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/views/files/useRawAssetUrl.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/views/files/view/LazyFileArtifacts.tsx` | reclassified | 0 | yes | its own graph: bundle failed: Could not resolve: "../assets/icons/file-types/sprite.svg?url" |
| `components/views/files/view/buildFileActions.tsx` | reclassified | 0 | yes | b: its graph imports sonner |
| `components/views/files/view/buildFileModeActions.tsx` | reclassified | 0 |  | no test: needs cases from the source |
| `components/views/files/view/buildFileSourceActions.tsx` | reclassified | 0 | yes | no test: needs cases from the source |
| `components/views/files/view/fileEncodingSaveError.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `components/views/files/view/fileViewEntries.ts` | reclassified | 0 |  | b: components/views/files/view/fileViewPaths.ts calls localeCompare, which QuickJS answers differently or NSH's React shim does not run |
| `components/views/files/view/fileViewKinds.ts` | reclassified | 0 | yes | b: lib/guests/file-editors.ts calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/views/files/view/fileViewPaths.ts` | reclassified | 0 |  | b: it calls localeCompare, which QuickJS answers differently or NSH's React shim does not run |
| `components/views/files/view/useFileClipboard.tsx` | reclassified | 0 | yes | b: its graph imports sonner |
| `components/views/files/view/useFileClosing.tsx` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/views/files/view/useFileDirectory.tsx` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/views/files/view/useFileDocument.tsx` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/views/files/view/useFileEditorExtensions.tsx` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, @codemirror/autocomplete, @codemirror/lang-json, @codemirror/language, @codemirror/lint, @codemirror/search, @codemirror/state, @codemirror/view, @lezer/highlight, @pierre/diffs, @pierre/highlights, @replit/codemirror-vim, react/jsx-dev-runtime, sonner, strip-json-comments |
| `components/views/files/view/useFileExternalActions.tsx` | reclassified | 0 | yes | b: its graph imports @capacitor/app, heic2any, sonner |
| `components/views/files/view/useFileFreshness.tsx` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/views/files/view/useFileImageFullscreen.tsx` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/views/files/view/useFileImageLoading.tsx` | reclassified | 0 | yes | b: it calls React's useEffect, which QuickJS answers differently or NSH's React shim does not run |
| `components/views/files/view/useFileImageNavigation.tsx` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/views/files/view/useFileKeybinds.tsx` | reclassified | 0 | yes | b: hooks/useKeybind.ts calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `components/views/files/view/useFileKinds.tsx` | reclassified | 0 | yes | b: components/views/files/view/fileViewPaths.ts calls localeCompare, which QuickJS answers differently or NSH's React shim does not run |
| `components/views/files/view/useFileLanguage.tsx` | reclassified | 0 | yes | b: its graph imports @codemirror/lang-css, @codemirror/lang-html, @codemirror/lang-javascript, @codemirror/lang-json, @codemirror/lang-markdown, @codemirror/lang-python, @codemirror/language, @codemirror/language-data, @codemirror/legacy-modes/mode/shell, @lezer/highlight |
| `components/views/files/view/useFileLayout.tsx` | reclassified | 0 |  | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/views/files/view/useFileMarkdownPreview.tsx` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/views/files/view/useFileMobileKeyboard.tsx` | reclassified | 0 |  | b: it calls React's useEffect, which QuickJS answers differently or NSH's React shim does not run |
| `components/views/files/view/useFileNavigation.tsx` | reclassified | 0 | yes | b: its graph imports @codemirror/view |
| `components/views/files/view/useFileOpening.tsx` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime, sonner |
| `components/views/files/view/useFileOperations.tsx` | reclassified | 0 | yes | b: its graph imports sonner |
| `components/views/files/view/useFilePreviewModes.tsx` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/views/files/view/useFileReadAloud.tsx` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/views/files/view/useFileSaveButtons.tsx` | reclassified | 0 |  | no test: needs cases from the source |
| `components/views/files/view/useFileSaving.tsx` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/views/files/view/useFileScope.tsx` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/views/files/view/useFileSearch.tsx` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/views/files/view/useFileTabs.tsx` | reclassified | 0 | yes | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `components/views/files/view/useFileThemes.tsx` | reclassified | 0 | yes | b: contexts/useThemeSystem.ts calls React's useContext, which QuickJS answers differently or NSH's React shim does not run |
| `components/views/files/view/useFileUploads.tsx` | reclassified | 0 | yes | b: its graph imports @base-ui/react/dialog, @base-ui/react/direction-provider, react/jsx-dev-runtime, sonner |
| `components/views/files/view/useTableDelimiter.ts` | reclassified | 0 |  | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useFileDraftAutoSaver.ts` | reclassified | 0 | yes | b: it calls React's useEffect, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/usePdfZoom.ts` | reclassified | 0 | yes | b: its graph imports react-dom |
| `lib/codemirror/codeFolding.ts` | reclassified | 0 |  | b: its graph imports @codemirror/language, @codemirror/view |
| `lib/codemirror/editingAids.ts` | reclassified | 0 |  | b: its graph imports @codemirror/autocomplete, @codemirror/language, @codemirror/search, @codemirror/state, @codemirror/view |
| `lib/codemirror/gitChangeGutter.ts` | reclassified | 0 |  | b: its graph imports @codemirror/state, @codemirror/view, @pierre/diffs |
| `lib/codemirror/importLinks.ts` | reclassified | 0 | yes | b: its graph imports @codemirror/language, @codemirror/state, @codemirror/view |
| `lib/codemirror/indentGuides.ts` | reclassified | 0 |  | b: its graph imports @codemirror/view |
| `lib/codemirror/jsonSyntaxLint.ts` | reclassified | 0 |  | b: its graph imports @codemirror/lang-json, @codemirror/lint, @codemirror/view, strip-json-comments |
| `lib/codemirror/stickyScope.ts` | reclassified | 0 |  | b: its graph imports @codemirror/language, @codemirror/view |
| `lib/codemirror/vimModeExtension.ts` | reclassified | 0 |  | b: its graph imports @codemirror/view, @replit/codemirror-vim |
| `lib/fileDrafts.ts` | reclassified | 105 | yes | runs the same in QuickJS (105 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/filePathMoves.ts` | reclassified | 13 | yes | runs the same in QuickJS (13 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/fileTreeChanges.ts` | passed | 11 | yes |  |
| `lib/fileTypeIcons.ts` | reclassified | 0 | yes | its own graph: bundle failed: Could not resolve: "../assets/icons/file-types/sprite.svg?url" |
| `lib/filesViewShowGitignored.ts` | reclassified | 0 | yes | b: its graph imports @capacitor/app, heic2any |
| `lib/guests/file-editor-channel.ts` | passed | 4 |  |  |
| `lib/guests/file-editors.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `lib/guests/files.ts` | reclassified | 4 | yes | runs the same in QuickJS (4 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/guests/frame-subscriptions.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `lib/guests/generate-results.ts` | passed | 12 |  |  |
| `lib/guests/generate.ts` | reclassified | 2 | yes | runs the same in QuickJS (2 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/guests/host-bridge.ts` | passed | 42 | yes |  |
| `lib/guests/host-linear-request.ts` | reclassified | 1 | yes | runs the same in QuickJS (1 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/guests/knowledge-effects.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/guests/knowledge.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/guests/microphone.ts` | reclassified | 1 |  | runs the same in QuickJS (1 cases), but it uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'navigator'.) |
| `lib/guests/navigation.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/guests/open-walkthrough.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/guests/project-icon.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/guests/session-usage.ts` | passed | 3 | yes |  |
| `lib/guests/shells.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/guests/status-controls.ts` | passed | 4 |  |  |
| `lib/guests/storage.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `lib/guests/tracker-connection.ts` | passed | 2 |  |  |
| `lib/guests/useGuestFrameUrl.ts` | reclassified | 0 | yes | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `lib/guests/useGuestTracker.ts` | reclassified | 0 | yes | b: it calls React's useContext, which QuickJS answers differently or NSH's React shim does not run |
| `lib/guests/useHostDevice.ts` | reclassified | 0 | yes | b: it calls React's createElement, which QuickJS answers differently or NSH's React shim does not run |
| `lib/guests/useHostTypography.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `lib/guests/workspace-effects.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/relay/inline-document.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `stores/utils/vscodeRuntime.ts` | reclassified | 3 | yes | runs the same in QuickJS (3 cases), but its runtime graph reaches lib/vscodeBootstrap.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `sync/document-attachments.ts` | passed | 13 |  |  |
| `components/layout/zoneSurfaceDragContext.ts` | reclassified | 0 |  | b: it calls React's useContext, which QuickJS answers differently or NSH's React shim does not run |
| `lib/ghostty/core.ts` | reclassified | 29 | yes | runs the same in QuickJS (29 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/ghostty/fonts.ts` | reclassified | 3 |  | runs the same in QuickJS (3 cases), but it uses what only a browser has (no-DOM type check: TS2584: Cannot find name 'document'. Do you need to change your target library? Try changing the 'lib' compiler option to include 'dom'.) |
| `lib/ghostty/hiddenBitmap.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `lib/ghostty/keyCodes.ts` | reclassified | 6 |  | runs the same in QuickJS (6 cases), but it uses what only a browser has (no-DOM type check: TS7017: Element implicitly has an 'any' type because type 'typeof globalThis' has no index signature.) |
| `lib/ghostty/renderer.ts` | reclassified | 7 | yes | runs the same in QuickJS (7 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/ghostty/runtime.ts` | reclassified | 0 | yes | no runnable test: lib/ghostty/core.test.ts: 10 of 13 cases cannot run under the runner: Error: ENOENT: no such file or directory, open '/tmp/shared-ts-iFMQc9/out/vendor/ghostty-vt.wasm' |
| `lib/ghostty/surface.ts` | reclassified | 22 | yes | runs the same in QuickJS (22 cases), but it uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'FontFace'.) |
| `lib/server-offline.ts` | failed | 0 | yes | lib/server-offline.test.ts: QuickJS: 3 of 3 cases differ; isServerOffline > a server on this machine is reachable without a network: failed: AssertionError: expected true to be false |
| `lib/terminalApi.ts` | reclassified | 0 | yes | b: its graph imports @capacitor/core |
| `lib/terminalFocus.ts` | reclassified | 1 |  | runs the same in QuickJS (1 cases), but it uses what only a browser has (no-DOM type check: TS2693: 'Element' only refers to a type, but is being used as a value here.) |
| `lib/terminalPreview.ts` | reclassified | 24 | yes | runs the same in QuickJS (24 cases), but it uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/terminalSessionObserver.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/projects/useOpenCodeTrustPause.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/directoryExplorerLabels.ts` | reclassified | 3 | yes | runs the same in QuickJS (3 cases), but its runtime graph reaches lib/utils.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'navigator'.) |
| `components/session/leadAppearanceRequest.ts` | reclassified | 0 | yes | no runnable test: components/session/leadAppearanceRequest.test.ts: graph: imports happy-dom |
| `components/session/project-context/knowledgeFormat.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime |
| `components/session/project-context/knowledgeRowStyle.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `components/session/project-context/memoryTidy.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/project-context/pendingKnowledgeDeletes.ts` | reclassified | 0 | yes | b: its graph imports sonner |
| `components/session/project-context/usePlanActions.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/project-context/useProjectTodoSend.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/project-context/useSessionKnowledgePins.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/project-import/openCodeProjectCandidates.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/project-import/useOpenCodeProjects.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/scheduledTaskDevice.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/scheduledTaskEditorDraft.ts` | reclassified | 0 | yes | b: its graph imports cron-parser |
| `components/session/scheduledTaskSchedule.ts` | reclassified | 0 | yes | b: it calls localeCompare, which QuickJS answers differently or NSH's React shim does not run |
| `components/session/scheduledTaskTargetResults.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sessionReadActions.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/sessionSidePanel.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/spaces/spaceActionsState.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/spaces/spaceFailureText.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `components/session/spaces/spaceModelKeys.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/spaces/spaceNetwork.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/todoSendExecution.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/useExistingRepositorySummary.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/session/useHighlightAlignment.ts` | reclassified | 0 |  | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `components/session/useReviewFlowStart.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/useScheduledTaskTargets.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/useSessionAiRenameAction.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/useSessionPlace.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/session/useSessionProjectLabel.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/views/archive/sessionSelectors.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/views/archive/useArchiveConversationSearch.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/views/archive/useArchiveProjects.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/views/archive/useWorktreeArchiveActions.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/dialog, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useFileSystemAccess.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useNestedSessionDiscovery.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useProjectHasSetup.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useSmallModelAvailability.ts` | reclassified | 0 | yes | b: it calls React's useEffect, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useWorktreeTopologyEvents.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/worktreeTopologyRevalidation.ts` | reclassified | 15 |  | runs the same in QuickJS (15 cases), but it uses what only a browser has (no-DOM type check: TS2584: Cannot find name 'document'. Do you need to change your target library? Try changing the 'lib' compiler option to include 'dom'.) |
| `lib/agentMemoryApi.ts` | reclassified | 0 | yes | no runnable test: stores/useAgentMemoryStore.test.ts: load-error: Unsupported: unsupported in the shared-ts runner: mock.module |
| `lib/cron.ts` | reclassified | 0 |  | b: its graph imports cron-parser |
| `lib/defaultSendSelection.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/goalObjectiveFiles.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `lib/guests/start-session.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/multirun/openSessionOrRun.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/sessionEvents.ts` | failed | 0 | yes | lib/gitApiHttp.test.ts: QuickJS: 7 of 76 cases differ; gitApiHttp network operations > rejects a stale-runtime completion without invalidating the active runtime cache: failed: TypeError: Invalid URL: /api/git/status?directory=%2Frepo-runtime-scope |
| `lib/sessionFolders/folderChanges.ts` | passed | 8 |  |  |
| `lib/sessionFolders/remoteSessions.ts` | reclassified | 0 |  | b: it calls localeCompare, which QuickJS answers differently or NSH's React shim does not run |
| `lib/sessionForkInheritance.ts` | passed | 19 | yes |  |
| `lib/sessionGoalActions.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/sessionKnowledgeApi.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/sessionLead.ts` | passed | 13 | yes |  |
| `lib/sessionLinks.ts` | reclassified | 16 | yes | runs the same in QuickJS (16 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/sessionListOrder.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/sessionNavigationHistory.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/sessionOperatorChild.ts` | passed | 10 | yes |  |
| `lib/sessionPins.ts` | reclassified | 0 | yes | no runnable test: components/session/sidebar/sessionSidebarRowModel.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/sessionTabScope.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/sessionTabs.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/sessionTitle.ts` | reclassified | 0 | yes | no runnable test: lib/sessionTitle.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/sessionTurnMetadata.ts` | passed | 3 |  |  |
| `lib/sessionWorkLineage.ts` | reclassified | 4 | yes | runs the same in QuickJS (4 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/sessionWorkMetadata.ts` | passed | 6 | yes |  |
| `lib/sessionWorkTitle.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `lib/sessionWorkflowMetadata.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `lib/spaces/space-access.ts` | reclassified | 13 | yes | runs the same in QuickJS (13 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/spaces/space-creation.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/spaces/space-setup.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/worktrees/branchSearch.ts` | passed | 10 | yes |  |
| `stores/globalSessions.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `stores/useSessionTabsStore.ts` | passed | 19 | yes |  |
| `sync/extension-session-links.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/lead-avatar-picks.ts` | reclassified | 2 | yes | runs the same in QuickJS (2 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `sync/session-record-intern.ts` | passed | 5 |  |  |
| `components/browser/AnnotationDictation.tsx` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react-dom, react/jsx-dev-runtime |
| `components/browser/previewPlaceHints.ts` | reclassified | 0 | yes | b: lib/i18n/useI18n.ts calls React's useContext, which QuickJS answers differently or NSH's React shim does not run |
| `components/browser/useAgentInputMark.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `components/browser/useAnnotationAttach.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/browser/useAnnotationVoice.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/browser/useAnnotationVoiceRun.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react-dom, react/jsx-dev-runtime, sonner |
| `components/browser/useBrowserOpenTabRequests.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/browser/useFrameAnnotation.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/browser/usePageDrawn.ts` | reclassified | 0 |  | b: components/browser/useWebviewFocusGuard.ts calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `components/browser/useSteadyStage.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/browser/useWebviewFocusGuard.ts` | reclassified | 0 |  | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `components/browser/useWebviewNavigation.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useBrowserAuthRequests.ts` | reclassified | 0 | yes | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useBrowserTabReferrer.ts` | reclassified | 0 | yes | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useDevServerWait.ts` | reclassified | 0 | yes | b: its graph imports @capacitor/core |
| `lib/browser/annotationScreenshot.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `lib/browser/annotationScreenshotStore.ts` | reclassified | 2 | yes | runs the same in QuickJS (2 cases), but it uses what only a browser has (no-DOM type check: TS7017: Element implicitly has an 'any' type because type 'typeof globalThis' has no index signature.) |
| `lib/browser/annotationSession.ts` | reclassified | 8 |  | runs the same in QuickJS (8 cases), but its runtime graph reaches lib/browser/annotationScreenshot.ts, which uses what only a browser has (no-DOM type check: TS2552: Cannot find name 'Image'. Did you mean 'image'?) |
| `lib/browser/announcedServers.ts` | reclassified | 0 |  | b: it calls React's useSyncExternalStore, which QuickJS answers differently or NSH's React shim does not run |
| `lib/browser/controlClient.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/browser/controlEvents.ts` | passed | 4 |  |  |
| `lib/browser/devServerWait.ts` | passed | 122 |  |  |
| `lib/browser/devServers.ts` | reclassified | 22 | yes | runs the same in QuickJS (22 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/browser/devTunnel.ts` | reclassified | 0 | yes | b: its graph imports @capacitor/core |
| `lib/browser/hiddenDevServers.ts` | reclassified | 0 | yes | b: it calls React's useSyncExternalStore, which QuickJS answers differently or NSH's React shim does not run |
| `lib/browser/history.ts` | passed | 14 |  |  |
| `lib/browser/hostCapability.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `lib/browser/mobileDevTunnel.ts` | reclassified | 0 | yes | b: its graph imports @capacitor/core |
| `lib/browser/overlayTheme.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `lib/browser/pageDriver.ts` | reclassified | 0 | yes | no runnable test: lib/browser/pageDriver.test.ts: graph: imports happy-dom |
| `lib/browser/preferredClient.ts` | reclassified | 13 | yes | runs the same in QuickJS (13 cases), but it uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/browser/previewFrameHost.ts` | reclassified | 6 |  | runs the same in QuickJS (6 cases), but it uses what only a browser has (no-DOM type check: TS2812: Property 'contentWindow' does not exist on type 'HTMLIFrameElement'. Try changing the 'lib' compiler option to include 'dom'.) |
| `lib/browser/uploads.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `lib/shortcuts/bindings.ts` | reclassified | 28 | yes | runs the same in QuickJS (28 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/shortcuts/config.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `lib/shortcuts/schema.ts` | reclassified | 19 | yes | runs the same in QuickJS (19 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `stores/useBrowserFaviconStore.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `stores/useBrowserHistoryStore.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `components/overview/overviewActions.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/overview/useOverviewData.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/overview/useWorktreeChangeRequests.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime, sonner |
| `components/sections/usage/useUsageMachine.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/usage/usageGroups.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/views/usage/usageHistoryStore.ts` | reclassified | 0 | yes | no runnable test: the linked tests never load it (components/views/usage/usageHistoryModel.test.ts: ran) |
| `components/views/usage/usageStatsStore.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useActivityTokens.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useOpenCodeProjectID.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useUsageHistoryOnOpen.ts` | reclassified | 0 | yes | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `lib/opencode/session-stats.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/overview/overviewModel.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/quota/extensionProviders.ts` | reclassified | 0 | yes | no runnable test: stores/useQuotaStore.extensionProviders.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/quota/fetchQuota.ts` | reclassified | 0 | yes | no runnable test: lib/quota/fetchQuota.test.ts: load-error: Unsupported: unsupported in the shared-ts runner: mock.module |
| `stores/config/metadata.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `stores/config/runtime.ts` | reclassified | 0 | yes | no runnable test: stores/useConfigStore.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, happy-dom, heic2any, react/jsx-dev-runtime, sonner |
| `stores/config/selectionResolution.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/search/conversationContextItems.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @base-ui/react/tooltip, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/search/conversationResultContext.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/search/searchScopes.ts` | reclassified | 0 | yes | no runnable test: the linked tests never load it (components/search/searchComponents.test.tsx: the test file is JSX) |
| `components/search/searchStatusText.ts` | reclassified | 0 | yes | b: lib/i18n/useI18n.ts calls React's useContext, which QuickJS answers differently or NSH's React shim does not run |
| `lib/paletteCommands.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/search/conversationSearch.ts` | passed | 8 |  |  |
| `lib/search/fuzzySearch.ts` | passed | 12 |  |  |
| `apps/VSCodeTrustReviewListener.tsx` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `apps/deepLinkNavigation.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `apps/deepLinks.ts` | reclassified | 9 | yes | runs the same in QuickJS (9 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `apps/initializeSharedPreferences.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `apps/ipadSidebarResize.ts` | reclassified | 0 | yes | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `apps/miniChatConfig.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `apps/mobileAccountMachines.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @capacitor/core |
| `apps/mobileAppContext.tsx` | reclassified | 0 |  | b: its graph imports react/jsx-dev-runtime |
| `apps/mobileClientTokenRedeem.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @capacitor/core |
| `apps/mobileConnectionDebug.ts` | reclassified | 0 | yes | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `apps/mobileConnectionRequests.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @capacitor/core |
| `apps/mobileConnections.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `apps/mobileHubMachine.ts` | passed | 3 | yes |  |
| `apps/mobileNativeChrome.ts` | reclassified | 0 | yes | b: its graph imports @capacitor/app, @capacitor/core, @capacitor/keyboard, @capacitor/status-bar |
| `apps/mobilePlanRequests.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `apps/mobilePushIdentity.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `apps/mobilePushSealKey.ts` | reclassified | 0 |  | b: its graph imports @capacitor/core |
| `apps/mobilePushTokens.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `apps/mobileQrScan.ts` | failed | 0 | yes | apps/mobileQrScan.test.ts: QuickJS: 3 of 9 cases differ; parseConnectionPayload > parses a v2 pairing link with direct + relay candidates: failed: Error: The "base64url" encoding is not supported |
| `apps/mobileRelayFetch.ts` | passed | 5 |  |  |
| `apps/mobileRequestHeaders.ts` | reclassified | 0 |  | no runnable test: apps/mobileConnections.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, node:http, react/jsx-dev-runtime, sonner |
| `apps/mobileSecureStorage.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage |
| `apps/mobileSessionFields.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `apps/mobileSettingsNavigation.ts` | reclassified | 3 | yes | runs the same in QuickJS (3 cases), but its runtime graph reaches lib/contextWindow/role.ts, which uses what only a browser has (no-DOM type check: TS7017: Element implicitly has an 'any' type because type 'typeof globalThis' has no index signature.) |
| `apps/mobileSidebar/mobileSessionActions.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `apps/mobileSidebar/mobileSidebarState.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `apps/mobileSidebar/useMobileSessionsSearch.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `apps/mobileWidgetSnapshot.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `apps/notificationInstanceSwitch.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `apps/runtimeEndpointReset.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `apps/useAppFontEffects.ts` | reclassified | 0 | yes | b: it calls React's useLayoutEffect, which QuickJS answers differently or NSH's React shim does not run |
| `apps/useEdgeSwipe.ts` | reclassified | 0 |  | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `apps/useFontsReady.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `apps/useMobileChangesReview.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, @pierre/diffs, heic2any, react/jsx-dev-runtime, sonner |
| `apps/useMobileDeepLinkHandlers.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `apps/useNativePushRegistration.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `apps/useNativeWidgetSync.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `apps/usePendingRequests.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `apps/vscodeTrustReview.ts` | passed | 2 | yes |  |
| `apps/widgetUsageSnapshot.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime |
| `components/auth/accountSignInText.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `components/auth/desktopClientToken.ts` | failed | 0 | yes | components/auth/desktopClientToken.test.ts: QuickJS: 1 of 1 cases differ; a token another window of this app renewed > replaces the revoked token only for the server this window is on: failed: AssertionError: expected "" to be "revoked-token" |
| `components/auth/sessionAuthRequests.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `components/connection/connectionRecovery.ts` | reclassified | 0 |  | no runnable test: the linked tests never load it (components/chat/FormsInChat.test.tsx: the test file is JSX) |
| `components/connection/watchConnectionRecovery.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/keyboard, @capacitor/push-notifications, @capacitor/status-bar, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/desktop/desktopSshConnection.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `components/desktop/desktopWindowOpens.ts` | reclassified | 0 |  | b: it calls React's useSyncExternalStore, which QuickJS answers differently or NSH's React shim does not run |
| `components/desktop/useHostMachines.ts` | reclassified | 0 | yes | b: hooks/useMachineList.ts calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/desktop/useOpenRemoteInstancesSettings.ts` | reclassified | 0 | yes | b: it calls React's useContext, which QuickJS answers differently or NSH's React shim does not run |
| `components/layout/useMachineHubProject.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/layout/useVSCodeInitialSession.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/layout/useVSCodeSidebarResize.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/providers/ThemeProvider.tsx` | reclassified | 0 | yes | b: its graph imports react/jsx-dev-runtime |
| `components/update/openCodeCompatibilityCheck.ts` | reclassified | 0 | yes | no runnable test: the linked tests never load it (components/update/OpenCodeCompatibilityGate.test.tsx: the test file is JSX) |
| `components/update/openCodeUpgrade.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `components/update/releaseNotes.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime |
| `contexts/RuntimeAPIProvider.tsx` | reclassified | 0 | yes | b: its graph imports react/jsx-dev-runtime |
| `contexts/ThemeSystemContext.tsx` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `contexts/content-cache-owner.ts` | failed | 0 | yes | contexts/content-cache-owner.test.ts: QuickJS: 1 of 7 cases differ; content cache owner > runtime endpoint changes clear cache but keep serving reads: failed: AssertionError: expected "value-1" to be "value-2" |
| `contexts/customThemeCache.ts` | passed | 4 | yes |  |
| `contexts/theme-storage.ts` | reclassified | 29 | yes | runs the same in QuickJS (29 cases), but it uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'localStorage'.) |
| `hooks/useAccountBrowserStep.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useAccountLoginError.ts` | reclassified | 0 |  | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useAccountPageNotices.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useAccountStoreConnection.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useAgentMemorySync.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useBrowserProviderSync.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useChatViewReveal.ts` | reclassified | 0 | yes | b: it calls React's useEffect, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useChatWidthAttribute.ts` | reclassified | 0 | yes | b: it calls React's useEffect, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useComposerAbortEscape.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useDesktopWorkflowRunClicks.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useDeviceRequestNotices.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useEnterprisePolicySync.ts` | reclassified | 0 | yes | b: it calls React's useEffect, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useFieldRecordingEngine.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react-dom, react/jsx-dev-runtime, sonner |
| `hooks/useGlobalSessionsPolling.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useGuestCatalogSync.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useGuestMarksSync.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useHasNativeSessionBanners.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useHostSwitcherRechecks.ts` | reclassified | 0 | yes | b: it calls React's useEffect, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useKeepScreenAwake.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useKeyboardShortcuts.ts` | reclassified | 0 | yes | its own graph: bundle failed: Could not resolve: "../assets/icons/file-types/sprite.svg?url" |
| `hooks/useMergedWorktreeCleanup.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useMiniChatKeyboardShortcuts.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useMobileChangedFileOpen.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useMobileChangesCommentNavigation.ts` | reclassified | 0 | yes | b: its graph imports @pierre/diffs, react/jsx-dev-runtime |
| `hooks/useMobileChangesNavigation.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useMouseHistoryButtons.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useOfflinePagesLink.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/usePartLoadFailedNotice.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime, sonner |
| `hooks/usePhonePagesList.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/usePushVisibilityBeacon.ts` | reclassified | 0 | yes | b: its graph imports @capacitor/app |
| `hooks/usePwaInstallPrompt.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime, sonner |
| `hooks/usePwaManifestSync.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useQueuedMessageAutoSend.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useQuotaProviderSync.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useRootScrollLock.ts` | reclassified | 0 |  | b: it calls React's useEffect, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useRouter.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useRoutingSync.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useSetAsideSettingsFilesToast.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, @capacitor/app, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useSettingsFileSync.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useSettingsKeyboardShortcuts.ts` | reclassified | 0 | yes | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useSourceControlProviderSync.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useTerminalSessionKeepalive.ts` | reclassified | 0 | yes | b: it calls React's useEffect, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useTrackerProviderSync.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useUpdatePolling.ts` | reclassified | 0 | yes | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useVSCodeTrustReview.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useWelcomeAccountLinks.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useWindowControlsOverlayLayout.ts` | reclassified | 0 | yes | b: it calls React's useEffect, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useWindowTitle.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/account/accountLinkStore.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `lib/account/browserKeys.ts` | failed | 0 |  | lib/account/browserKeys.test.ts: QuickJS: 1 of 4 cases differ; browser keys > keep their private halves inside the browser: value 3 of 6 differs (Bun rejected "InvalidAccessError: key is not extractable", QuickJS rejected "Error: Userdata of quickjs_jit_stdlib::exceptions::ExceptionPrimordial) |
| `lib/account/browserLogin.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `lib/account/machineConnectFlow.ts` | passed | 8 |  |  |
| `lib/account/phoneAccount.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/account/relayWake.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/account/status.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `lib/appearanceAutoSave.ts` | reclassified | 0 | yes | b: its graph imports @capacitor/app, heic2any |
| `lib/debug.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/desktop-auto-update.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `lib/desktop.ts` | failed | 0 | yes | lib/desktop.test.ts: QuickJS: 5 of 14 cases differ; desktop local origin > counts the desktop's own server as local: failed: AssertionError: expected false to be true |
| `lib/desktopCurrentHost.ts` | failed | 0 | yes | lib/desktopCurrentHost.test.ts: QuickJS: 3 of 6 cases differ; The instance the desktop window is on > names an unsaved address on the packaged page by that address: failed: AssertionError: expected {"id":"custom","label":"Instance","url":""} to equal {"id":"custom","label":"http://127.0.0.1:3000/","url":"http://127.0.0.1:3000/"} |
| `lib/desktopHostActions.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/desktopHostStatus.ts` | reclassified | 0 | yes | no runnable test: lib/desktopHostStatus.test.ts: load-error: Unsupported: unsupported in the shared-ts runner: mock.module |
| `lib/desktopHostWake.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/desktopHosts.ts` | failed | 0 | yes | lib/desktopCurrentHost.test.ts: QuickJS: 3 of 6 cases differ; The instance the desktop window is on > names an unsaved address on the packaged page by that address: failed: AssertionError: expected {"id":"custom","label":"Instance","url":""} to equal {"id":"custom","label":"http://127.0.0.1:3000/","url":"http://127.0.0.1:3000/"} |
| `lib/desktopInstallLinks.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `lib/desktopNative.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `lib/desktopRelayRestore.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/desktopRuntime.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `lib/desktopSafeStart.ts` | reclassified | 4 | yes | runs the same in QuickJS (4 cases), but it uses what only a browser has (no-DOM type check: TS7017: Element implicitly has an 'any' type because type 'typeof globalThis' has no index signature.) |
| `lib/desktopServerService.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `lib/desktopSsh.ts` | failed | 0 | yes | lib/desktopSsh.test.ts: QuickJS: 4 of 6 cases differ; opening a project in an editor over SSH > applies only to a window on an SSH-forwarded instance: failed: AssertionError: expected false to be true |
| `lib/diagnostics/capture.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/diagnostics/export.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/diagnostics/timeline.ts` | passed | 8 |  |  |
| `lib/directoryPersistence.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/editorFocus.ts` | reclassified | 0 |  | no runnable test: lib/editorFocus.test.ts: graph: imports happy-dom |
| `lib/guests/badge-store.ts` | passed | 1 |  |  |
| `lib/guests/load-marks.ts` | reclassified | 12 | yes | runs the same in QuickJS (12 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/guests/surface-client.ts` | reclassified | 0 | yes | b: its graph imports @capacitor/core |
| `lib/guests/surfaces.ts` | passed | 31 | yes |  |
| `lib/mobileBackLayers.ts` | reclassified | 1 |  | runs the same in QuickJS (1 cases), but it uses what only a browser has (no-DOM type check: TS2693: 'Element' only refers to a type, but is being used as a value here.) |
| `lib/mobileChatInsets.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `lib/mobileKeyboardInsets.ts` | reclassified | 0 |  | no runnable test: components/inline-picker/placement.test.ts: graph: imports happy-dom |
| `lib/mobileKeyboardMode.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `lib/mobileKeyboardTiming.ts` | reclassified | 4 | yes | runs the same in QuickJS (4 cases), but it uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'CSS'.) |
| `lib/modelPrefsAutoSave.ts` | reclassified | 0 | yes | b: its graph imports @capacitor/app, heic2any |
| `lib/nativeCameraCaptures.ts` | reclassified | 0 | yes | b: its graph imports @capacitor/core |
| `lib/nativeFileShare.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `lib/nativeImagePaste.ts` | reclassified | 0 | yes | b: its graph imports @capacitor/core |
| `lib/nativeNotifications.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/nativeSharedFiles.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, @capacitor/core, react/jsx-dev-runtime, sonner |
| `lib/nativeShortcutRequests.ts` | reclassified | 0 | yes | b: its graph imports @capacitor/core |
| `lib/openCodeProxyNotice.ts` | reclassified | 0 | yes | b: its graph imports sonner |
| `lib/openInApps.ts` | failed | 0 |  | lib/desktopSsh.test.ts: QuickJS: 4 of 6 cases differ; opening a project in an editor over SSH > applies only to a window on an SSH-forwarded instance: failed: AssertionError: expected false to be true |
| `lib/penDragRelay.ts` | reclassified | 0 |  | no runnable test: the linked tests never load it (components/views/git/GitSidebarColumn.test.tsx: the test file is JSX) |
| `lib/router/notificationNavigation.ts` | reclassified | 0 | yes | no runnable test: the linked tests never load it (hooks/useRouter.test.tsx: the test file is JSX) |
| `lib/serverAvailability.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/keyboard, @capacitor/push-notifications, @capacitor/status-bar, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/shortcuts/registry.ts` | reclassified | 20 |  | runs the same in QuickJS (20 cases), but it uses what only a browser has (no-DOM type check: TS2693: 'KeyboardEvent' only refers to a type, but is being used as a value here.) |
| `lib/theme/cssGenerator.ts` | reclassified | 26 | yes | runs the same in QuickJS (26 cases), but it uses what only a browser has (no-DOM type check: TS2584: Cannot find name 'document'. Do you need to change your target library? Try changing the 'lib' compiler option to include 'dom'.) |
| `lib/theme/themeBackground.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `lib/theme/themeLook.ts` | reclassified | 6 |  | runs the same in QuickJS (6 cases), but it uses what only a browser has (no-DOM type check: TS2584: Cannot find name 'document'. Do you need to change your target library? Try changing the 'lib' compiler option to include 'dom'.) |
| `lib/timing/useScrollToLineTarget.ts` | reclassified | 0 |  | b: it calls React's useEffect, which QuickJS answers differently or NSH's React shim does not run |
| `lib/timing/withDeadline.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `lib/viewedNodePlan.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `lib/vscodeBootstrap.ts` | reclassified | 5 |  | runs the same in QuickJS (5 cases), but it uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/vscodeSessionEditorState.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `lib/workspace/toggleExpandedZone.ts` | reclassified | 4 | yes | runs the same in QuickJS (4 cases), but it uses what only a browser has (no-DOM type check: TS7017: Element implicitly has an 'any' type because type 'typeof globalThis' has no index signature.) |
| `styles/katex-css.ts` | reclassified | 0 |  | b: its graph imports katex/dist/katex.min.css |
| `sync/host-session-status-seed.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/last-session-cache.ts` | passed | 6 | yes |  |
| `sync/last-session-restore.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/pending-session-assists.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/session-live-work.ts` | passed | 11 | yes |  |
| `components/layout/zoneSync.ts` | reclassified | 0 | yes | no runnable test: components/layout/zoneSync.test.ts: graph: imports happy-dom |
| `components/machine-work/machineWorkDialogState.ts` | reclassified | 0 |  | no runnable test: the linked tests never load it (components/layout/HeaderSessionActionsMenuItems.test.tsx: the test file is JSX) |
| `components/onboarding/desktopRecoveryConfig.ts` | reclassified | 17 | yes | runs the same in QuickJS (17 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `components/references/labelWrites.ts` | reclassified | 0 |  | b: it calls React's useSyncExternalStore, which QuickJS answers differently or NSH's React shim does not run |
| `components/references/referenceCache.ts` | reclassified | 0 | yes | b: it calls React's useSyncExternalStore, which QuickJS answers differently or NSH's React shim does not run |
| `components/references/trackerReplyDrafts.ts` | reclassified | 0 | yes | no runnable test: the linked tests never load it (components/references/ReferencePreview.trackerReply.test.tsx: the test file is JSX) |
| `components/references/usePreviewReturnScroll.ts` | reclassified | 0 |  | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `components/sourceBoard/boardRepository.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/sourceBoard/changeRequestWrites.ts` | reclassified | 0 |  | b: it calls React's useSyncExternalStore, which QuickJS answers differently or NSH's React shim does not run |
| `components/sourceBoard/mutationKey.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `components/sourceBoard/openTrackerItem.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/sourceBoard/pullAttachments.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/sourceBoard/threadActions.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime, sonner |
| `components/sourceBoard/trackerItemRequest.tsx` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/sourceBoard/updateItemComment.ts` | passed | 4 |  |  |
| `components/sourceBoard/updateItemText.ts` | passed | 3 |  |  |
| `components/sourceBoard/useBoardRevalidation.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/sourceBoard/useOutsideRepository.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/views/branchDiffScope.ts` | reclassified | 0 |  | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `components/views/planSendPrompt.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/views/stickyScrollbarBinding.ts` | reclassified | 0 |  | no runnable test: components/views/stickyScrollbarBinding.test.ts: graph: imports happy-dom |
| `components/views/useDiffToolbarFit.ts` | reclassified | 0 |  | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `components/views/useFilePreviewScrollPosition.ts` | reclassified | 0 | yes | b: its graph imports @pierre/diffs, react-dom |
| `components/views/useFileViewVirtualizer.ts` | reclassified | 0 |  | b: its graph imports @pierre/diffs |
| `components/views/useLastTurnDiff.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useDesktopTrackerItemClicks.ts` | reclassified | 0 | yes | b: it calls React's useEffect, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useIssueAssigneeCandidates.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useKeptProjectProgress.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useSendProjectChoices.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useSessionMovePlan.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useTrackerItemRequestAnswers.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/codemirror/documentSymbols.ts` | reclassified | 0 |  | b: its graph imports @codemirror/language |
| `lib/integrations-catalog/vendor-logos.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `lib/multirun/autoFusion.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/multirun/fusion.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/multirun/keep.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/multirun/laneData.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/multirun/launcher.ts` | reclassified | 0 |  | no runnable test: the linked tests never load it (lib/multirun/autoFusion.test.tsx: the test file is JSX) |
| `lib/multirun/useLaneSummaries.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/trackedItems/model.ts` | passed | 58 | yes |  |
| `stores/useSourceBoardStore.ts` | reclassified | 6 | yes | runs the same in QuickJS (6 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `components/comments/codeSelectionComments.ts` | reclassified | 0 | yes | b: its graph imports @codemirror/view |
| `components/comments/index.ts` | reclassified | 0 | yes | its own graph: bundle failed: Could not resolve: "../assets/icons/file-types/sprite.svg?url" |
| `components/comments/useCommentEnterSubmit.ts` | reclassified | 0 | yes | b: lib/hardwareKeyboard.ts calls React's useSyncExternalStore, which QuickJS answers differently or NSH's React shim does not run |
| `components/comments/useCommentImagePaste.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/comments/useInlineCommentController.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/comments/useLineNumberDragSelection.ts` | reclassified | 0 |  | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/comments/useOpenCommentSource.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, @pierre/diffs, heic2any, react/jsx-dev-runtime, sonner |
| `components/emoji/useEmojiPicker.tsx` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react-dom, react/jsx-dev-runtime |
| `components/inline-picker/useTextareaInlinePicker.tsx` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react-dom, react/jsx-dev-runtime |
| `components/layout/LazyPluginPane.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react-dom, react/jsx-dev-runtime, sonner |
| `components/layout/ProjectActionsScope.tsx` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/layout/ZoneFitArbiter.tsx` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/layout/contextPanelHeaderSlotContext.ts` | reclassified | 0 |  | b: it calls React's useContext, which QuickJS answers differently or NSH's React shim does not run |
| `components/layout/guestPaneVisibility.ts` | reclassified | 2 |  | runs the same in QuickJS (2 cases), but it uses what only a browser has (no-DOM type check: TS7017: Element implicitly has an 'any' type because type 'typeof globalThis' has no index signature.) |
| `components/layout/projectActionsRunnerContext.ts` | reclassified | 0 |  | b: it calls React's useContext, which QuickJS answers differently or NSH's React shim does not run |
| `components/layout/rawMessagePreview.ts` | reclassified | 0 |  | b: it calls toLocaleString, which QuickJS answers differently or NSH's React shim does not run |
| `components/layout/rightSlot.ts` | reclassified | 0 |  | no runnable test: the linked tests never load it (components/layout/PluginPane.openSurface.test.tsx: the test file is JSX) |
| `components/layout/useClosingZoneTab.ts` | reclassified | 0 |  | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/layout/useContextPanelDetach.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/layout/useContextZoneCloseAction.ts` | reclassified | 0 | yes | b: lib/i18n/useI18n.ts calls React's useContext, which QuickJS answers differently or NSH's React shim does not run |
| `components/layout/useProjectActionsRunner.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/layout/useSidebarPeek.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/layout/zoneDrag.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `components/layout/zoneFitWatch.ts` | reclassified | 8 | yes | runs the same in QuickJS (8 cases), but its runtime graph reaches lib/contextWindow/role.ts, which uses what only a browser has (no-DOM type check: TS7017: Element implicitly has an 'any' type because type 'typeof globalThis' has no index signature.) |
| `components/layout/zoneHosts.ts` | reclassified | 0 |  | no runnable test: components/layout/__tests__/contextPanelTerminalTarget.test.ts: graph: bundle failed: BuildMessage: "key" prop after a {...spread} is deprecated in JSX. Falling back to classic runtime.; Could not resolve: "../assets/icons/file-types/sprite.svg?url" |
| `components/layout/zoneInteractiveContext.ts` | reclassified | 0 |  | b: it calls React's useContext, which QuickJS answers differently or NSH's React shim does not run |
| `components/model-picker/useModelPickerSectionRail.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `components/references/liveReferences.ts` | reclassified | 0 | yes | no runnable test: the linked tests never load it (components/references/liveReferences.test.tsx: the test file is JSX) |
| `components/references/projectUploads.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/references/referenceLinks.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `components/references/referenceSources.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/references/referenceTextDrafts.ts` | reclassified | 0 | yes | no runnable test: the linked tests never load it (components/references/ReferencePreview.edit.test.tsx: the test file is JSX) |
| `components/references/useReferenceBrowser.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/references/useRepositoryFilterMemory.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `components/ui/index.ts` | reclassified | 0 | yes | b: its graph imports sonner |
| `components/ui/menu-disabled-reason.ts` | reclassified | 0 |  | b: it calls React's useContext, which QuickJS answers differently or NSH's React shim does not run |
| `components/ui/menu-window-dismiss.ts` | reclassified | 0 |  | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `components/ui/tab-strip-wheel.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `components/ui/useCalendarPreferences.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime |
| `contexts/DiffWorkerProvider.tsx` | reclassified | 0 | yes | b: its graph imports @pierre/diffs, @pierre/diffs/worker, @pierre/diffs/worker/worker.js?worker&url, @pierre/highlights, react/jsx-dev-runtime |
| `contexts/runtimeAPIContext.ts` | reclassified | 0 |  | no runnable test: components/chat/MarkdownRendererImpl.test.ts: graph: bundle failed: Could not resolve: "../assets/icons/file-types/sprite.svg?url" |
| `contexts/runtimeAPIRegistry.ts` | passed | 20 |  |  |
| `contexts/useThemeSystem.ts` | reclassified | 0 |  | b: it calls React's useContext, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/keyboard-shortcut-dom.ts` | reclassified | 0 |  | no runnable test: hooks/keyboard-shortcut-dom.test.ts: graph: imports happy-dom |
| `hooks/useAccountMachineConnect.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useAccountMachines.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useAccountOnOpen.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useAgentColors.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useAgentStatusLabel.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime |
| `hooks/useBlobImageUrl.ts` | reclassified | 0 |  | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useBranchComparisonBase.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useBranchPullRequestRequest.ts` | reclassified | 0 | yes | b: it calls React's useId, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useCallableModelProviders.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useChatsRoot.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useComposerAddress.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useComposerConfigDirectory.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useContextWindowLimits.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useContextWindowOwner.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useContextWindowPanel.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useDebouncedValue.ts` | reclassified | 0 |  | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useDesktopRemoteHostActive.ts` | reclassified | 0 | yes | b: it calls React's useSyncExternalStore, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useDesktopWindowControlsLayout.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `hooks/useDurationTicker.ts` | reclassified | 0 | yes | b: it calls React's useContext, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useEffectiveDirectory.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useFireworks.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useFontPreferences.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `hooks/useGitComparison.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, @pierre/diffs, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useGrowingList.ts` | reclassified | 0 |  | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useGuestInstallLinks.ts` | reclassified | 0 | yes | b: it calls React's useEffect, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useGuestSurfaces.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useGuestUpdateNotice.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useIdleDesktopUpdate.ts` | reclassified | 0 | yes | b: it calls React's useEffect, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useInstallLinks.ts` | reclassified | 0 | yes | b: hooks/useGuestInstallLinks.ts calls React's useEffect, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useIntegrationCatalogPrefetch.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useIsContributorWorktree.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useKeybind.ts` | reclassified | 0 | yes | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useKnowledgeDraft.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useLatestRef.ts` | reclassified | 0 |  | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useLayoutAnimationMs.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `hooks/useLimitFailoverNotices.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useListScrollMemory.ts` | reclassified | 0 |  | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useMachineBranch.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useMachineCheckoutNavigation.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useMachineList.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useMachines.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useMenuActions.ts` | reclassified | 0 | yes | its own graph: bundle failed: Could not resolve: "../assets/icons/file-types/sprite.svg?url" |
| `hooks/useMessageSearch.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useMessageTTS.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useModelLists.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useNestedGitDirectory.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useOnDemandComponent.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useOpenCodeReadiness.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useOpenUntilSettled.ts` | reclassified | 0 | yes | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/usePageColors.ts` | reclassified | 0 | yes | b: it calls React's useContext, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/usePaletteShortcuts.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/usePinWidthThroughLayoutAnimation.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `hooks/useProjectContextOwner.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useProjectRepositories.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useProviderLogo.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useProviderModelVisibility.ts` | reclassified | 0 | yes | b: its graph imports @capacitor/app, heic2any |
| `hooks/usePullRequestComparison.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useQrDataUrl.ts` | reclassified | 0 |  | b: its graph imports qrcode |
| `hooks/useRelayLimitToast.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime, sonner |
| `hooks/useRequestedCommitComparison.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime, sonner |
| `hooks/useReviewScopeCommentJump.ts` | reclassified | 0 | yes | b: its graph imports @pierre/diffs, react/jsx-dev-runtime |
| `hooks/useRowTooltip.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useRuntimeAPIs.ts` | reclassified | 0 | yes | b: it calls React's useContext, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useSayTTS.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useServerTTS.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useSessionAutoCleanup.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useSessionGoal.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useSessionStatusBootstrap.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `hooks/useSettingsDirectory.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useSettingsRuntimeContext.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useShownSteerWait.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useTakenCommentLocation.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useThemeInstallLinks.ts` | reclassified | 0 | yes | b: it calls React's useEffect, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useTrackerReferenceFilter.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useTraySync.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useWebNotificationStream.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `hooks/useWindowPointerRelease.ts` | reclassified | 0 |  | b: it calls React's useEffect, which QuickJS answers differently or NSH's React shim does not run |
| `hooks/useWorktreeBootstrapPending.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime, sonner |
| `lib/account/accountKeysPrompt.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/account/machines.ts` | passed | 3 |  |  |
| `lib/account/phoneAccountSwitch.ts` | reclassified | 0 | yes | no runnable test: lib/account/accountsOff.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/account/phoneEnterprise.ts` | reclassified | 1 | yes | runs the same in QuickJS (1 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/account/phoneKeys.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/account/phoneNotifications.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/account/phoneStorage.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/account/serverAccount.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/account/storage.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/api/files-errors.ts` | passed | 36 |  |  |
| `lib/api/git-identity.ts` | passed | 54 | yes |  |
| `lib/api/git-path-diff.ts` | failed | 0 |  | lib/gitApiHttp.test.ts: QuickJS: 7 of 76 cases differ; gitApiHttp network operations > rejects a stale-runtime completion without invalidating the active runtime cache: failed: TypeError: Invalid URL: /api/git/status?directory=%2Frepo-runtime-scope |
| `lib/appLinkSchemes.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `lib/appearanceEvents.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `lib/appearancePersistence.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `lib/background-network.ts` | reclassified | 6 | yes | runs the same in QuickJS (6 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/boundGitNetworkOperation.ts` | reclassified | 78 | yes | runs the same in QuickJS (78 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/chatDirectories.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/chatDraftPersistence.ts` | reclassified | 12 | yes | runs the same in QuickJS (12 cases), but its runtime graph reaches sync/performance-diagnostics.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/chatQuoteAnchor.ts` | reclassified | 0 |  | b: its graph imports streamdown |
| `lib/chunkLoadRecovery.ts` | reclassified | 0 | yes | b: it calls React's createElement, which QuickJS answers differently or NSH's React shim does not run |
| `lib/clipboard.ts` | reclassified | 7 |  | runs the same in QuickJS (7 cases), but it uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'navigator'.) |
| `lib/closeTabTarget.ts` | reclassified | 0 | yes | no runnable test: lib/closeTabTarget.test.ts: graph: imports happy-dom |
| `lib/codemirror/codeHighlight.ts` | reclassified | 0 | yes | b: its graph imports @codemirror/state, @codemirror/view, @pierre/highlights |
| `lib/codemirror/findShortcut.ts` | reclassified | 0 | yes | b: its graph imports @codemirror/search, @codemirror/state, @codemirror/view |
| `lib/codemirror/flexokiTheme.ts` | reclassified | 0 | yes | b: its graph imports @codemirror/language, @codemirror/view, @lezer/highlight |
| `lib/codemirror/languageByExtension.ts` | reclassified | 0 | yes | b: its graph imports @codemirror/lang-css, @codemirror/lang-html, @codemirror/lang-javascript, @codemirror/lang-json, @codemirror/lang-markdown, @codemirror/lang-python, @codemirror/language, @codemirror/language-data, @codemirror/legacy-modes/mode/shell, @lezer/highlight |
| `lib/codemirror/searchPanelSpace.ts` | reclassified | 0 |  | b: its graph imports @codemirror/search, @codemirror/state, @codemirror/view |
| `lib/columnWidthMemory.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `lib/commentLocation.ts` | reclassified | 10 | yes | runs the same in QuickJS (10 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/connectLinkHeadersConfirm.ts` | failed | 0 | yes | lib/connectLinkHeadersConfirm.test.ts: QuickJS: 1 of 5 cases differ; a link refused for its headers names the rule it broke: failed: Error: The "base64url" encoding is not supported |
| `lib/connectionPayload.ts` | failed | 0 |  | apps/mobileQrScan.test.ts: QuickJS: 3 of 9 cases differ; parseConnectionPayload > parses a v2 pairing link with direct + relay candidates: failed: Error: The "base64url" encoding is not supported |
| `lib/contextFileOpenGuard.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime, sonner |
| `lib/contextWindow/layoutState.ts` | reclassified | 8 | yes | runs the same in QuickJS (8 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/contextWindow/panel.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/contextWindow/role.ts` | reclassified | 1 |  | runs the same in QuickJS (1 cases), but it uses what only a browser has (no-DOM type check: TS7017: Element implicitly has an 'any' type because type 'typeof globalThis' has no index signature.) |
| `lib/contextWindow/runtime.ts` | failed | 0 | yes | lib/contextWindow/runtime.test.ts: QuickJS: 1 of 1 cases differ; a detached window can take a verified direct route for the saved host its owner reaches through relay: failed: AssertionError: expected {"apiBaseUrl":"http://localhost:1","clientToken":"","runtimeKey":"","requestHeaders":{}} to match {"apiBaseUrl":"http://localhost:1","runtimeKey":"","requestHeaders":{"X-Fixture-Route":"test"}} |
| `lib/contextWindow/storage.ts` | reclassified | 4 | yes | runs the same in QuickJS (4 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/contextWindow/store.ts` | reclassified | 0 |  | no runnable test: lib/contextWindow/guest-surface.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, happy-dom, heic2any, react/jsx-dev-runtime, sonner |
| `lib/controlStreamHeartbeat.ts` | reclassified | 0 | yes | no runnable test: lib/terminalSessionObserver.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, happy-dom, heic2any, react/jsx-dev-runtime, sonner |
| `lib/customProviderIcons.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `lib/customProviderLogos.ts` | reclassified | 0 | yes | b: lib/runtimeObjectUrl.ts calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `lib/detectDevServer.ts` | reclassified | 7 | yes | runs the same in QuickJS (7 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/device.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `lib/dictation/fieldDictation.ts` | reclassified | 0 |  | b: its graph imports react-dom |
| `lib/dictation/use-dictation-audio-source.ts` | reclassified | 0 |  | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `lib/diff/patchFileDiff.ts` | reclassified | 0 |  | b: its graph imports @pierre/diffs |
| `lib/diff/workerFactory.ts` | reclassified | 0 |  | b: its graph imports @pierre/diffs/worker/worker.js?worker&url |
| `lib/diffCommentOrigin.ts` | reclassified | 10 | yes | runs the same in QuickJS (10 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/directoryRequests.ts` | reclassified | 2 | yes | runs the same in QuickJS (2 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/directoryShowHidden.ts` | reclassified | 0 | yes | b: its graph imports @capacitor/app, heic2any |
| `lib/easter-eggs/calendar.ts` | reclassified | 0 |  | b: it calls Intl, which QuickJS answers differently or NSH's React shim does not run (lib/easter-eggs/lines.test.ts › calendar > moving holidays follow their own calendars: Chinese, Hebrew and Islamic dates come from Intl.DateTimeFormat calendars, which NSH's Intl does not have) |
| `lib/easter-eggs/easterEggCopy.ts` | reclassified | 0 | yes | b: lib/i18n/useI18n.ts calls React's useContext, which QuickJS answers differently or NSH's React shim does not run |
| `lib/easter-eggs/lines.ts` | reclassified | 0 |  | b: it calls Intl, toLocaleString, which QuickJS answers differently or NSH's React shim does not run (lib/easter-eggs/lines.test.ts › lines > only a clear net deletion gets a line, in the right plural: the plural comes from Intl.PluralRules, which NSH's Intl does not have) |
| `lib/editorCodeMetrics.ts` | reclassified | 0 | yes | b: lib/device.ts calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `lib/exportSession.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime |
| `lib/guests/actions.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime |
| `lib/guests/capabilities.ts` | reclassified | 0 |  | no runnable test: lib/guests/workspace.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/guests/commands.ts` | passed | 2 |  |  |
| `lib/guests/device-storage-records.ts` | passed | 5 |  |  |
| `lib/guests/device-storage.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `lib/guests/dialog-store.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/guests/folders.ts` | passed | 14 | yes |  |
| `lib/guests/frame-url.ts` | reclassified | 0 | yes | no runnable test: lib/guests/frame-url.test.ts: graph: imports happy-dom |
| `lib/guests/icon.ts` | passed | 9 | yes |  |
| `lib/guests/install-request.ts` | reclassified | 2 | yes | runs the same in QuickJS (2 cases), but its runtime graph reaches lib/contextWindow/role.ts, which uses what only a browser has (no-DOM type check: TS7017: Element implicitly has an 'any' type because type 'typeof globalThis' has no index signature.) |
| `lib/guests/install.ts` | reclassified | 11 | yes | runs the same in QuickJS (11 cases), but it uses what only a browser has (no-DOM type check: TS7017: Element implicitly has an 'any' type because type 'typeof globalThis' has no index signature.) |
| `lib/guests/item-store.ts` | reclassified | 7 | yes | runs the same in QuickJS (7 cases), but it uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'MessageChannel'.) |
| `lib/guests/links.ts` | passed | 11 |  |  |
| `lib/guests/load-catalog.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/guests/marks.ts` | failed | 0 | yes | lib/guests/marks-store.test.ts: QuickJS: 1 of 8 cases differ; useGuestMarksStore > an update that changes nothing keeps every list a row reads: failed: ReferenceError: structuredClone is not defined |
| `lib/guests/model-pick.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/guests/oauth-store.ts` | reclassified | 2 | yes | runs the same in QuickJS (2 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/guests/open-surface.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/guests/open-url.ts` | reclassified | 11 | yes | runs the same in QuickJS (11 cases), but its runtime graph reaches lib/contextWindow/role.ts, which uses what only a browser has (no-DOM type check: TS7017: Element implicitly has an 'any' type because type 'typeof globalThis' has no index signature.) |
| `lib/guests/parse.ts` | passed | 31 |  |  |
| `lib/guests/phone.ts` | reclassified | 31 | yes | runs the same in QuickJS (31 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/guests/relay-document.ts` | reclassified | 0 | yes | no runnable test: lib/guests/relay-document.test.ts: graph: imports happy-dom |
| `lib/guests/resolve.ts` | reclassified | 0 |  | no runnable test: the linked tests never load it (components/layout/GuestHosts.test.tsx: the test file is JSX) |
| `lib/guests/run-action.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/guests/service.ts` | failed | 0 | yes | lib/guests/service.test.ts: QuickJS: 1 of 6 cases differ; a panel request to its service > bytes move in a WebView without AbortSignal.timeout and AbortSignal.any: failed: AssertionError: expected {"ok":false,"code":"HOST_REJECTED","message":"Request failed."} to equal {"ok":true,"result":{"status":200,"bytes":Uint8Array[1,2,3]}} |
| `lib/guests/session-action.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/guests/store.ts` | passed | 39 |  |  |
| `lib/guests/workspace.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/hardwareKeyboard.ts` | reclassified | 0 |  | b: it calls React's useSyncExternalStore, which QuickJS answers differently or NSH's React shim does not run |
| `lib/i18n/bootstrap.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `lib/i18n/context.tsx` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime |
| `lib/i18n/index.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime |
| `lib/i18n/intl.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `lib/i18n/react-context.ts` | reclassified | 0 |  | no runnable test: the linked tests never load it (components/chat/uiBlocks/UiBlock.test.tsx: the test file is JSX) |
| `lib/i18n/runtime.ts` | reclassified | 39 (+2 excluded) |  | runs the same in QuickJS (39 cases), but it uses what only a browser has (no-DOM type check: TS2812: Property 'closest' does not exist on type 'Element'. Try changing the 'lib' compiler option to include 'dom'.) |
| `lib/i18n/store.ts` | reclassified | 23 | yes | runs the same in QuickJS (23 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/i18n/useI18n.ts` | reclassified | 0 |  | b: it calls React's useContext, which QuickJS answers differently or NSH's React shim does not run |
| `lib/idle-desktop-update.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `lib/integrations-catalog/generate-brand-icons.mjs` | reclassified | 0 |  | b: its graph imports node:fs |
| `lib/integrations-catalog/generate-vendor-logos.mjs` | reclassified | 0 |  | b: its graph imports node:fs, node:path, sharp |
| `lib/integrations-catalog/probe-mcp.mjs` | reclassified | 0 |  | no test: needs cases from the source |
| `lib/layoutAnimation.ts` | reclassified | 9 |  | runs the same in QuickJS (9 cases), but it uses what only a browser has (no-DOM type check: TS7017: Element implicitly has an 'any' type because type 'typeof globalThis' has no index signature.) |
| `lib/leadReturn.ts` | passed | 7 | yes |  |
| `lib/linkedIssues.ts` | passed | 48 |  |  |
| `lib/locations/folderPresence.ts` | reclassified | 0 | yes | b: it calls React's useEffect, which QuickJS answers differently or NSH's React shim does not run |
| `lib/locations/location.ts` | reclassified | 6 | yes | runs the same in QuickJS (6 cases), but its runtime graph reaches lib/vscodeBootstrap.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/locations/machine-work-api.ts` | reclassified | 0 | yes | no runnable test: the linked tests never load it (components/sections/machines/MachineAccountDialog.test.tsx: the test file is JSX) |
| `lib/locations/machineCheckout.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `lib/locations/nodes-api.ts` | reclassified | 0 | yes | no runnable test: the linked tests never load it (apps/mobileHubMachine.test.ts: ran) |
| `lib/locations/nodes-store.ts` | reclassified | 17 | yes | runs the same in QuickJS (17 cases), but it uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'localStorage'.) |
| `lib/locations/traits.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `lib/locations/useDraftRemoteTarget.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/locations/useMachineSessionEvidence.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/locations/useRemoteCatalogDirectory.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/magicPromptRequest.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `lib/magicPrompts.ts` | failed | 0 | yes | lib/magicPrompts.test.ts: QuickJS: 2 of 3 cases differ; loadMagicPrompts > reads the prompts of the directory as sessionDirectory, so a space folder stays on the host: failed: TypeError: Invalid URL: /api/magic-prompts?sessionDirectory=%2Fspaces%2Fspace-1%2Frepo |
| `lib/measure-shown-row.ts` | reclassified | 0 |  | b: its graph imports @tanstack/react-virtual |
| `lib/messageSearch.ts` | reclassified | 8 | yes | runs the same in QuickJS (8 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/messages/assistantError.ts` | passed | 19 |  |  |
| `lib/messages/attachmentPreview.ts` | reclassified | 17 | yes | runs the same in QuickJS (17 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/messages/contextParts.ts` | reclassified | 152 | yes | runs the same in QuickJS (152 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/messages/leadReturnLabel.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `lib/messages/messageMarkdown.ts` | reclassified | 0 | yes | no runnable test: lib/sessionTitle.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/messages/quoteDisplayText.ts` | passed | 11 | yes |  |
| `lib/modelEfforts.ts` | reclassified | 7 | yes | runs the same in QuickJS (7 cases), but its runtime graph reaches lib/contextWindow/role.ts, which uses what only a browser has (no-DOM type check: TS7017: Element implicitly has an 'any' type because type 'typeof globalThis' has no index signature.) |
| `lib/motion/tuning.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `lib/motion/useSizeMorph.ts` | reclassified | 0 |  | b: it calls React's useRef, which QuickJS answers differently or NSH's React shim does not run |
| `lib/multirun/createSession.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/multirun/identity.ts` | passed | 12 | yes |  |
| `lib/multirun/openParallelComposer.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/multirun/runActions.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/multirun/runs.ts` | reclassified | 0 | yes | b: it calls localeCompare, which QuickJS answers differently or NSH's React shim does not run |
| `lib/multirun/useMultiRuns.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/nodeToolView.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/notifications/notificationShapes.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `lib/openchamberConfig.ts` | reclassified | 0 | yes | no runnable test: lib/guests/start-session.integration.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/openchamberEvents.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/openchamberSignalEvents.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `lib/opencode/agent-unavailable-error.ts` | reclassified | 0 |  | no runnable test: sync/form-request-error.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/opencode/background-image.ts` | passed | 3 |  |  |
| `lib/opencode/background-shell.ts` | passed | 47 |  |  |
| `lib/opencode/client.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/opencode/compatibility.ts` | reclassified | 0 | yes | no runnable test: the linked tests never load it (components/update/OpenCodeCompatibilityGate.test.tsx: the test file is JSX) |
| `lib/opencode/configError.ts` | passed | 4 |  |  |
| `lib/opencode/dispatched-session.ts` | passed | 7 |  |  |
| `lib/opencode/events.ts` | reclassified | 105 | yes | runs the same in QuickJS (105 cases), but its runtime graph reaches lib/opencode/history-image.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'FileReader'.) |
| `lib/opencode/folder-agents.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `lib/opencode/history-image.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `lib/opencode/ids.ts` | passed | 5 |  |  |
| `lib/opencode/integration-catalog.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/opencode/location-plugins.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `lib/opencode/location-work.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/opencode/messageCursor.ts` | failed | 0 |  | lib/opencode/messageCursor.test.ts: QuickJS: 1 of 1 cases differ; encodes the next cursor OpenCode returns for a page ending at the message: failed: Error: The "base64url" encoding is not supported |
| `lib/opencode/messagePaging.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/opencode/plugins.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/opencode/projection.ts` | reclassified | 41 | yes | runs the same in QuickJS (41 cases), but its runtime graph reaches lib/opencode/history-image.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'FileReader'.) |
| `lib/opencode/prompt-origin.ts` | passed | 3 |  |  |
| `lib/opencode/prompt-resend.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `lib/opencode/provider-tracker.ts` | reclassified | 0 | yes | no runnable test: lib/opencode/provider-tracker.test.ts: load-error: Unsupported: unsupported in the shared-ts runner: mock.module |
| `lib/opencode/renderPageShare.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `lib/opencode/reply-command.ts` | passed | 9 |  |  |
| `lib/opencode/runtime-routing.ts` | reclassified | 0 |  | b: its graph imports @opencode/client |
| `lib/opencode/server-capabilities.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `lib/opencode/session-notices.ts` | reclassified | 82 | yes | runs the same in QuickJS (82 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/opencode/session-page.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/opencode/session-status.ts` | reclassified | 0 |  | no runnable test: sync/global-blocking-requests.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/opencode/subagent-run.ts` | passed | 40 |  |  |
| `lib/opencode/temp-files.ts` | passed | 1 |  |  |
| `lib/opencode/toolInputSchemas.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `lib/opencode/tools.ts` | passed | 73 |  |  |
| `lib/opencode/websearch.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/opencode/wire-admission.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `lib/opencodeTrust.ts` | reclassified | 0 | yes | no runnable test: lib/opencode/client.trust.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/p256Point.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `lib/pairingHeaders.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `lib/passkeys.ts` | reclassified | 0 | yes | b: its graph imports @simplewebauthn/browser |
| `lib/persistence.ts` | reclassified | 0 | yes | b: its graph imports @capacitor/app, heic2any |
| `lib/pinnedInWork.ts` | reclassified | 0 | yes | b: its graph imports @capacitor/app, heic2any |
| `lib/platform.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `lib/projectActionOpenUrl.ts` | passed | 6 |  |  |
| `lib/projectActionSelection.ts` | reclassified | 2 | yes | runs the same in QuickJS (2 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/projectActionTerminal.ts` | reclassified | 14 | yes | runs the same in QuickJS (14 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/projectContextApi.ts` | reclassified | 0 | yes | no runnable test: hooks/useProjectContextOwner.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/projectContextSync.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/projectId.ts` | passed | 12 |  |  |
| `lib/projectMeta.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `lib/projectResolution.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/quota/index.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime |
| `lib/quota/utils.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime |
| `lib/readControlEvents.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `lib/relay/crypto.ts` | failed | 0 |  | lib/relay/tunnel-client.test.ts: QuickJS: 2 of 27 cases differ; createRelayTunnelClient > a body source with zero chunks still delivers an explicit empty body frame: value 3 of 5 differs (Bun expect {"frameType":1,"streamId":1,"payload":Uint8Array[123,34,109,101,116,104,1, QuickJS expect {"frameType":1,"streamId":1,"payload":Uint8Array[123,34,109,101,116,104,1) |
| `lib/relay/handshake.ts` | failed | 0 |  | lib/relay/tunnel-client.test.ts: QuickJS: 2 of 27 cases differ; createRelayTunnelClient > a body source with zero chunks still delivers an explicit empty body frame: value 3 of 5 differs (Bun expect {"frameType":1,"streamId":1,"payload":Uint8Array[123,34,109,101,116,104,1, QuickJS expect {"frameType":1,"streamId":1,"payload":Uint8Array[123,34,109,101,116,104,1) |
| `lib/relay/native-websocket.ts` | reclassified | 0 |  | b: its graph imports @capacitor/core |
| `lib/relay/protocol.ts` | failed | 0 |  | lib/relay/tunnel-client.test.ts: QuickJS: 2 of 27 cases differ; createRelayTunnelClient > a body source with zero chunks still delivers an explicit empty body frame: value 3 of 5 differs (Bun expect {"frameType":1,"streamId":1,"payload":Uint8Array[123,34,109,101,116,104,1, QuickJS expect {"frameType":1,"streamId":1,"payload":Uint8Array[123,34,109,101,116,104,1) |
| `lib/relay/runtime-socket.ts` | reclassified | 0 | yes | b: its graph imports @capacitor/core |
| `lib/relay/runtime-tunnel.ts` | failed | 0 | yes | lib/runtime-switch.test.ts: QuickJS: 3 of 5 cases differ; runtime endpoint switching > uses the injected SSH forward at boot and replaces it on host switches: failed: AssertionError: expected false to be true |
| `lib/relay/tunnel-client.ts` | failed | 0 | yes | lib/relay/tunnel-client.test.ts: QuickJS: 2 of 27 cases differ; createRelayTunnelClient > a body source with zero chunks still delivers an explicit empty body frame: value 3 of 5 differs (Bun expect {"frameType":1,"streamId":1,"payload":Uint8Array[123,34,109,101,116,104,1, QuickJS expect {"frameType":1,"streamId":1,"payload":Uint8Array[123,34,109,101,116,104,1) |
| `lib/relay/tunnel-codec.ts` | failed | 0 |  | lib/relay/tunnel-client.test.ts: QuickJS: 2 of 27 cases differ; createRelayTunnelClient > a body source with zero chunks still delivers an explicit empty body frame: value 3 of 5 differs (Bun expect {"frameType":1,"streamId":1,"payload":Uint8Array[123,34,109,101,116,104,1, QuickJS expect {"frameType":1,"streamId":1,"payload":Uint8Array[123,34,109,101,116,104,1) |
| `lib/relay/tunnel-payloads.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `lib/restartOpenCode.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/reviewFlow.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/router/appOrigins.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `lib/router/backGuard.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `lib/router/index.ts` | reclassified | 0 | yes | b: lib/router/serializeRoute.ts calls localeCompare, which QuickJS answers differently or NSH's React shim does not run |
| `lib/router/messageFocus.ts` | reclassified | 8 | yes | runs the same in QuickJS (8 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/router/openSessionFromRoute.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/router/parseRoute.ts` | reclassified | 9 | yes | runs the same in QuickJS (9 cases), but it uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/router/serializeRoute.ts` | reclassified | 0 |  | b: it calls localeCompare, which QuickJS answers differently or NSH's React shim does not run |
| `lib/routing/autoUnavailableNotice.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime, sonner |
| `lib/runtime-asset.ts` | reclassified | 0 | yes | no runnable test: the linked tests never load it (components/views/files/protectedAssets.test.tsx: the test file is JSX) |
| `lib/runtime-auth-expiry.ts` | reclassified | 0 | yes | no runnable test: lib/openchamberEvents.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/runtime-auth.ts` | failed | 0 | yes | components/auth/desktopClientToken.test.ts: QuickJS: 1 of 1 cases differ; a token another window of this app renewed > replaces the revoked token only for the server this window is on: failed: AssertionError: expected "" to be "revoked-token" |
| `lib/runtime-cleanup.ts` | reclassified | 0 | yes | no runnable test: lib/runtime-cleanup.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/runtime-fetch.ts` | reclassified | 0 | yes | no runnable test: apps/mobileConnections.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, node:http, react/jsx-dev-runtime, sonner |
| `lib/runtime-switch.ts` | failed | 0 | yes | components/auth/desktopClientToken.test.ts: QuickJS: 1 of 1 cases differ; a token another window of this app renewed > replaces the revoked token only for the server this window is on: failed: AssertionError: expected "" to be "revoked-token" |
| `lib/runtime-url.ts` | failed | 0 | yes | lib/runtime-switch.test.ts: QuickJS: 3 of 5 cases differ; runtime endpoint switching > uses the injected SSH forward at boot and replaces it on host switches: failed: AssertionError: expected false to be true |
| `lib/runtimeObjectUrl.ts` | reclassified | 0 | yes | b: it calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `lib/runtimeSurface.ts` | reclassified | 0 | yes | no runnable test: lib/runtimeSurface.test.ts: graph: imports happy-dom |
| `lib/scheduledTasksApi.ts` | reclassified | 2 | yes | runs the same in QuickJS (2 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/serverCompatibility.ts` | reclassified | 4 | yes | runs the same in QuickJS (4 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/settings/machine-target.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/settings/metadata.ts` | reclassified | 0 | yes | no runnable test: lib/settings/search.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/settings/parsers.ts` | reclassified | 0 | yes | b: lib/runtimeObjectUrl.ts calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `lib/settings/referencePreviewDisplayFields.ts` | reclassified | 0 | yes | b: lib/runtimeObjectUrl.ts calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `lib/settings/registry-snapshot.ts` | reclassified | 0 | yes | b: its graph imports @capacitor/app, heic2any, node:fs, node:path, node:url |
| `lib/settings/registry.ts` | reclassified | 0 | yes | b: its graph imports @capacitor/app, heic2any |
| `lib/settings/sessionCostFields.ts` | reclassified | 0 | yes | b: lib/runtimeObjectUrl.ts calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `lib/settings/setAsideSettingsFiles.ts` | reclassified | 0 | yes | b: its graph imports @capacitor/app, heic2any |
| `lib/settings/surface.ts` | reclassified | 0 | yes | no runnable test: stores/useQuotaStore.same-origin.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/settings/vscodeNavigation.ts` | reclassified | 0 |  | no runnable test: apps/vscodeSettingsNavigation.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/settingsSynced.ts` | reclassified | 0 |  | no runnable test: stores/useSmallModelStore.test.ts: graph: imports happy-dom |
| `lib/share-pages/answer.ts` | reclassified | 0 |  | no runnable test: lib/share-pages/answer.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/sharedTrustConfirmation.ts` | reclassified | 0 | yes | no runnable test: lib/guests/start-session.integration.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/shiki/appThemeRegistry.ts` | reclassified | 0 |  | b: its graph imports @pierre/diffs |
| `lib/shiki/diffsHighlighter.ts` | reclassified | 0 |  | b: its graph imports @pierre/diffs |
| `lib/shortcuts/dispatcher.ts` | reclassified | 16 | yes | runs the same in QuickJS (16 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/shortcuts/index.ts` | failed | 0 | yes | lib/i18n/messages.test.ts: QuickJS: the test did not end in 30 s |
| `lib/sidebarSections.ts` | passed | 37 | yes |  |
| `lib/sidebarSessionRows.ts` | passed | 3 | yes |  |
| `lib/smallModel.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/spaces/release.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `lib/spaces/space-apply.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/spaces/space-archives.ts` | reclassified | 0 | yes | no runnable test: sync/session-ui-store.test.js: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/spaces/space-close.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/spaces/space-disk.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime |
| `lib/spaces/space-drafts.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/spaces/space-mark.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/spaces/space-model-offer.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/spaces/space-repair.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/spaces/space-route.ts` | reclassified | 3 | yes | runs the same in QuickJS (3 cases), but its runtime graph reaches lib/vscodeBootstrap.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/spaces/spaces-api.ts` | reclassified | 34 | yes | runs the same in QuickJS (34 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/spaces/spaces-store.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/spaces/useSpaceModelPicker.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/startupDiagnostics.ts` | failed | 0 | yes | lib/startupDiagnostics.test.ts: QuickJS: 2 of 10 cases differ; startup diagnostics > rejects malformed health data: value 4 of 4 differs (Bun rejected "SyntaxError: JSON Parse error: Unexpected identifier \"not\"", QuickJS rejected "SyntaxError: unexpected token: 'not'") |
| `lib/surfaceAttention.ts` | reclassified | 0 |  | no runnable test: lib/surfaceAttention.test.ts: graph: imports happy-dom |
| `lib/test-http-server.ts` | reclassified | 0 |  | b: its graph imports node:http |
| `lib/textSelection.ts` | reclassified | 0 |  | no runnable test: lib/textSelection.test.ts: graph: imports happy-dom |
| `lib/theme/themes/index.ts` | failed | 0 |  | lib/agentColors.test.ts: QuickJS: 2 of 7 cases differ; aliases, near-duplicates and the Build green do not consume separate palette slots: failed: ReferenceError: structuredClone is not defined |
| `lib/theme/themes/presets.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `lib/timing/afterDelay.ts` | reclassified | 0 |  | no runnable test: the linked tests never load it (components/chat/engine/native/messagePopup.parity.test.tsx: the test file is JSX) |
| `lib/timing/delay.ts` | reclassified | 0 |  | no runnable test: the linked tests never load it (components/chat/engine/native/assistant/assistantMessage.parity.test.tsx: the test file is JSX) |
| `lib/timing/everyDelay.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `lib/timing/onEachFrame.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `lib/timing/onNextFrame.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `lib/timing/waitAtMost.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `lib/timing/withAbortDeadline.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `lib/toolHelpers.ts` | passed | 7 | yes |  |
| `lib/trackedItems/fromLinks.ts` | passed | 43 | yes |  |
| `lib/trackedItems/interest.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/trackers/descriptor.ts` | passed | 1 | yes |  |
| `lib/trackers/matchTrackerUrl.ts` | reclassified | 70 | yes | runs the same in QuickJS (70 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/trackers/registry.ts` | reclassified | 5 | yes | runs the same in QuickJS (5 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/trackers/sources.ts` | reclassified | 0 | yes | b: it calls React's useEffect, which QuickJS answers differently or NSH's React shim does not run |
| `lib/updateChannel.ts` | reclassified | 0 |  | b: it calls Intl, which QuickJS answers differently or NSH's React shim does not run |
| `lib/updateInstallError.ts` | reclassified | 5 | yes | runs the same in QuickJS (5 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/url.ts` | reclassified | 22 | yes | runs the same in QuickJS (22 cases), but it uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/utils.ts` | reclassified | 3 | yes | runs the same in QuickJS (3 cases), but it uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'navigator'.) |
| `lib/uuid.ts` | passed | 2 |  |  |
| `lib/walkthrough/api.ts` | reclassified | 0 | yes | no runnable test: lib/walkthrough/api.test.ts: load-error: Unsupported: unsupported in the shared-ts runner: mock.module |
| `lib/watchedFiles.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/web-update.ts` | reclassified | 11 | yes | runs the same in QuickJS (11 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `lib/workflows/api.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/workflows/model.ts` | passed | 13 |  |  |
| `lib/workflows/panel.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/workflows/project-scope.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/workflows/report.ts` | passed | 7 |  |  |
| `lib/workflows/store.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/workflows/triggered.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/workspace/zones.ts` | passed | 20 | yes |  |
| `lib/worktreeSessionCreator.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/worktrees/integrateCheckouts.ts` | reclassified | 0 | yes | no runnable test: lib/projectResolution.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/worktrees/integrateTopology.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/worktrees/relocateRestoredSession.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/worktrees/sessionWorktreeMove.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/worktrees/worktreeArchive.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/worktrees/worktreeBootstrap.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime, sonner |
| `lib/worktrees/worktreeCreate.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/worktrees/worktreeListing.ts` | reclassified | 0 | yes | b: it calls localeCompare, which QuickJS answers differently or NSH's React shim does not run |
| `lib/worktrees/worktreeManager.bench.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/worktrees/worktreeManager.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/worktrees/worktreeRemovalState.ts` | reclassified | 0 | yes | no runnable test: lib/worktrees/worktreeManager.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, happy-dom, heic2any, react/jsx-dev-runtime, sonner |
| `lib/worktrees/worktreeStartDirectory.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/worktrees/worktreeStatus.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/worktrees/worktreeTopologyRefresh.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `lib/worktrees/worktreeUse.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `share-document/messages.ts` | reclassified | 0 | yes | b: its graph imports node:fs, node:path, node:url |
| `share-document/shims/extension-blocks.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `share-document/shims/i18n.ts` | reclassified | 0 | yes | b: lib/i18n/useI18n.ts calls React's useContext, which QuickJS answers differently or NSH's React shim does not run |
| `share-document/shims/ui-store.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `share-document/themes.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `stores/appLinkTrustStore.ts` | passed | 9 | yes |  |
| `stores/catalogRefresh.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `stores/config/activation.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `stores/config/agentSelection.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `stores/config/agents.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `stores/config/catalogHydration.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `stores/config/catalogLifecycle.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `stores/config/catalogRequests.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `stores/config/connection.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `stores/config/defaultSelection.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `stores/config/defaults.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `stores/config/directories.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `stores/config/initialState.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `stores/config/modelSelection.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `stores/config/persistence.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `stores/config/projectDefaults.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `stores/config/projectErrors.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `stores/config/providers.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `stores/config/selectors.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `stores/config/subscriptions.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `stores/config/voice.ts` | reclassified | 0 | yes | b: its graph imports @capacitor/app, heic2any |
| `stores/config/worktreeProjects.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `stores/configCatalogCache.ts` | failed | 0 |  | stores/configCatalogCache.test.ts: QuickJS: the test did not end in 30 s |
| `stores/contextStore.ts` | reclassified | 0 | yes | no runnable test: components/chat/__tests__/issue-3036-stale-model.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @base-ui/react/menu, @base-ui/react/tooltip, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @dnd-kit/core, @dnd-kit/sortable, @dnd-kit/utilities, @openchamber/ui/lib/api/files-api, @openchamber/ui/lib/api/files-errors, @openchamber/ui/lib/api/types, @openchamber/ui/lib/desktop, @openchamber/ui/lib/gitApiHttp, @openchamber/ui/lib/locations/localProjectRoots, @openchamber/ui/lib/locations/location, @openchamber/ui/lib/nativeFileShare, @openchamber/ui/lib/opencode/client, @openchamber/ui/lib/router/notificationNavigation, @openchamber/ui/lib/runtime-fetch, @openchamber/ui/lib/runtime-switch, @openchamber/ui/lib/runtime-url, @openchamber/ui/lib/settings/surface, @openchamber/ui/lib/source-control/providers/descriptor, @openchamber/ui/lib/spaces/space-route, @openchamber/ui/lib/terminalApi, @openchamber/ui/lib/trackers/descriptor, @openchamber/ui/lib/trackers/legacyLinear, @openchamber/ui/stores/useDirectoryStore, @opencode/client, @tanstack/react-virtual, happy-dom, heic2any, react-dom, react-dom/client, react/jsx-dev-runtime, sonner |
| `stores/globalSessionsMerge.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `stores/linkedChangeRequestSummary.ts` | reclassified | 0 | yes | no runnable test: stores/useGitHubPrStatusStore.test.ts: load-error: Unsupported: unsupported in the shared-ts runner: mock.module |
| `stores/messageQueueMentions.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `stores/messageQueueServer.ts` | reclassified | 0 | yes | b: its graph imports heic2any |
| `stores/messageQueueStore.ts` | reclassified | 0 | yes | b: its graph imports @capacitor/app, heic2any |
| `stores/session-project-request.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `stores/skillSupportingFile.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `stores/test-support/directoryEnvironment.ts` | reclassified | 0 |  | b: its graph imports happy-dom |
| `stores/ui/appearanceActions.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `stores/ui/contextPanelState.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `stores/ui/contextTabActions.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `stores/ui/contextTabs.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `stores/ui/initialState.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `stores/ui/navigationActions.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `stores/ui/persistence.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `stores/ui/preferenceActions.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `stores/ui/preferences.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `stores/ui/workspaceActions.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `stores/useAgentMemoryStore.ts` | reclassified | 0 | yes | no runnable test: stores/useAgentMemoryStore.test.ts: load-error: Unsupported: unsupported in the shared-ts runner: mock.module |
| `stores/useAgentsStore.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `stores/useAutoReviewStore.ts` | reclassified | 5 | yes | runs the same in QuickJS (5 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `stores/useBtwStore.ts` | passed | 16 | yes |  |
| `stores/useChangeRequestContextStore.ts` | reclassified | 7 | yes | runs the same in QuickJS (7 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `stores/useCommandsStore.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `stores/useCommitSelectionStore.ts` | reclassified | 1 | yes | runs the same in QuickJS (1 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `stores/useConfigStore.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `stores/useDirectoryStore.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `stores/useEnterprisePolicyStore.ts` | reclassified | 1 | yes | runs the same in QuickJS (1 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `stores/useFileSearchStore.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `stores/useFilesViewTabsStore.ts` | reclassified | 125 | yes | runs the same in QuickJS (125 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `stores/useGitBaseBranchStore.ts` | reclassified | 0 | yes | no runnable test: lib/guests/navigation.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `stores/useGitHubPrStatusStore.ts` | reclassified | 4 | yes | runs the same in QuickJS (4 cases), but it uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `stores/useGitIdentitiesStore.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `stores/useGitStore.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime, sonner |
| `stores/useGlobalSessionsStore.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `stores/useInlineCommentDraftStore.ts` | reclassified | 31 | yes | runs the same in QuickJS (31 cases), but it uses what only a browser has (no-DOM type check: TS7017: Element implicitly has an 'any' type because type 'typeof globalThis' has no index signature.) |
| `stores/useInputHistoryStore.ts` | reclassified | 10 | yes | runs the same in QuickJS (10 cases), but it uses what only a browser has (no-DOM type check: TS7017: Element implicitly has an 'any' type because type 'typeof globalThis' has no index signature.) |
| `stores/useMcpConfigStore.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `stores/useMcpStore.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `stores/useMessageSelectionStore.ts` | reclassified | 0 |  | no runnable test: components/chat/messageSelection/selectableUnits.test.ts: graph: bundle failed: Could not resolve: "../assets/icons/file-types/sprite.svg?url" |
| `stores/useModelPickerSectionsStore.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `stores/useMultiRunStore.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `stores/useOpenChamberAccountStore.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `stores/useOpenInAppsStore.ts` | reclassified | 0 | yes | b: its graph imports @capacitor/app, heic2any |
| `stores/usePluginsStore.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `stores/useProjectContextStore.ts` | reclassified | 0 | yes | no runnable test: lib/guests/knowledge.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, happy-dom, heic2any, react/jsx-dev-runtime, sonner |
| `stores/useProjectsStore.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `stores/usePullRequestSelectionStore.ts` | passed | 2 |  |  |
| `stores/useQuotaStore.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `stores/useReferencePreviewDisplayStore.ts` | reclassified | 0 | yes | no runnable test: stores/useReferencePreviewDisplayStore.test.ts: graph: imports @capacitor/app, heic2any |
| `stores/useRoutingStore.ts` | reclassified | 0 | yes | no runnable test: stores/useConfigStore.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, happy-dom, heic2any, react/jsx-dev-runtime, sonner |
| `stores/useSessionCostSettingsStore.ts` | reclassified | 0 | yes | no runnable test: lib/settings/registry.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, node:fs, node:path, node:url, react/jsx-dev-runtime, sonner |
| `stores/useSessionDisplayStore.ts` | reclassified | 7 | yes | runs the same in QuickJS (7 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `stores/useSessionDraftsStore.ts` | reclassified | 4 | yes | runs the same in QuickJS (4 cases), but it uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'FileReader'.) |
| `stores/useSessionFoldersStore.ts` | reclassified | 0 | yes | b: lib/sessionFolders/remoteSessions.ts calls localeCompare, which QuickJS answers differently or NSH's React shim does not run |
| `stores/useSessionGoalArmStore.ts` | reclassified | 0 |  | no runnable test: sync/draft-first-send.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `stores/useSessionMultiSelectStore.ts` | passed | 6 |  |  |
| `stores/useSessionPinnedStore.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `stores/useSessionWarmingStore.ts` | reclassified | 2 | yes | runs the same in QuickJS (2 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `stores/useSkillsCatalogStore.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `stores/useSkillsStore.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `stores/useSnippetsStore.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `stores/useSourceControlAuthStore.ts` | reclassified | 5 | yes | runs the same in QuickJS (5 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `stores/useTerminalStore.ts` | reclassified | 154 | yes | runs the same in QuickJS (154 cases), but it uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `stores/useTrackedItemsStore.ts` | reclassified | 5 | yes | runs the same in QuickJS (5 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `stores/useTrackerAuthStore.ts` | reclassified | 0 | yes | no runnable test: components/sourceBoard/openTrackerItem.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @openchamber/ui/lib/api/files-api, @openchamber/ui/lib/api/files-errors, @openchamber/ui/lib/api/types, @openchamber/ui/lib/desktop, @openchamber/ui/lib/gitApiHttp, @openchamber/ui/lib/locations/localProjectRoots, @openchamber/ui/lib/locations/location, @openchamber/ui/lib/nativeFileShare, @openchamber/ui/lib/opencode/client, @openchamber/ui/lib/router/notificationNavigation, @openchamber/ui/lib/runtime-fetch, @openchamber/ui/lib/runtime-switch, @openchamber/ui/lib/runtime-url, @openchamber/ui/lib/settings/surface, @openchamber/ui/lib/source-control/providers/descriptor, @openchamber/ui/lib/spaces/space-route, @openchamber/ui/lib/terminalApi, @openchamber/ui/lib/trackers/descriptor, @openchamber/ui/lib/trackers/legacyLinear, @openchamber/ui/stores/useDirectoryStore, @opencode/client, happy-dom, heic2any, react-dom/client, react/jsx-dev-runtime, sonner |
| `stores/useUIStore.ts` | reclassified | 180 | yes | runs the same in QuickJS (180 cases), but its runtime graph reaches lib/contextWindow/role.ts, which uses what only a browser has (no-DOM type check: TS7017: Element implicitly has an 'any' type because type 'typeof globalThis' has no index signature.) |
| `stores/useUpdateStore.ts` | reclassified | 0 | yes | b: lib/device.ts calls React's useState, which QuickJS answers differently or NSH's React shim does not run |
| `stores/useWalkthroughStore.ts` | reclassified | 0 | yes | no runnable test: lib/guests/open-walkthrough.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `stores/useWebSearchStore.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `stores/utils/requestsInFlight.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `stores/utils/safeStorage.ts` | passed | 23 |  |  |
| `stores/utils/streamDebug.ts` | reclassified | 3 |  | runs the same in QuickJS (3 cases), but it uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `stores/waitForOpenCodeConnection.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/auto-review-sync.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/background-images.ts` | reclassified | 0 | yes | b: it calls localeCompare, which QuickJS answers differently or NSH's React shim does not run |
| `sync/background-shells.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/binary.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `sync/blocking-request-recovery.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/bootstrap.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/bulk-archive-echo.ts` | reclassified | 0 | yes | no runnable test: sync/__tests__/sync-context-session-events.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/control-stream-sync.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/debug.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `sync/detached-child.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/directory-event-batch.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/dormant-locations.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/draft-session-metadata.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `sync/event-flush-clock.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `sync/event-pipeline.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/event-reducer.ts` | reclassified | 61 | yes | runs the same in QuickJS (61 cases), but its runtime graph reaches lib/opencode/history-image.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'FileReader'.) |
| `sync/event-routing-index.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/extension-waits.ts` | passed | 2 |  |  |
| `sync/global-blocking-requests.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/global-session-status.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/global-sync-store.ts` | reclassified | 0 |  | no runnable test: sync/catalog-refresh-routing.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/input-store.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/later-pages-sync.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/later-pages.ts` | reclassified | 0 |  | no test: needs cases from the source |
| `sync/lead-return.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `sync/live-aggregate.ts` | reclassified | 9 |  | runs the same in QuickJS (9 cases), but its runtime graph reaches sync/performance-diagnostics.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `sync/location-release.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/materialization.ts` | reclassified | 106 | yes | runs the same in QuickJS (106 cases), but its runtime graph reaches lib/opencode/history-image.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'FileReader'.) |
| `sync/message-queue-sync.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/message-stream-heartbeat.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `sync/notification-store.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/operator-children-done.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/persist-cache.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/pr-watch.ts` | passed | 5 |  |  |
| `sync/reconnect-recovery.ts` | reclassified | 18 | yes | runs the same in QuickJS (18 cases), but its runtime graph reaches lib/opencode/history-image.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'FileReader'.) |
| `sync/retry.ts` | reclassified | 0 |  | no runnable test: sync/retry.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/revert-outcome.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/revert-stage.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/selection-store.ts` | reclassified | 28 | yes | runs the same in QuickJS (28 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `sync/send-failure-classification.ts` | reclassified | 0 | yes | no runnable test: lib/opencode/client.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/session-actions.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/session-activity-timing.ts` | reclassified | 0 | yes | no runnable test: sync/global-session-status.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/session-admission-rule.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/session-admission.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/session-archive-batch.ts` | reclassified | 0 | yes | no runnable test: sync/session-pins.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/session-cache-retention.ts` | reclassified | 0 | yes | no runnable test: sync/session-cache-retention.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/session-child-index.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `sync/session-children-window.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/session-cold-window.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `sync/session-deletion-cleanup.ts` | reclassified | 0 | yes | b: its graph imports @capacitor/app, heic2any |
| `sync/session-descendants.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/session-drafts-sync.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/session-folders-sync.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/session-lead.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/session-load-retry.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `sync/session-materialization-recovery.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/session-message-hooks.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/session-message-loader.ts` | reclassified | 0 | yes | no runnable test: lib/sessionTitle.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/session-message-records.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/session-metadata-helpers.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/session-optimistic-edits.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/session-ordering.ts` | reclassified | 0 | yes | b: it calls localeCompare, which QuickJS answers differently or NSH's React shim does not run |
| `sync/session-page-listing.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/session-pins.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/session-prefetch-cache.ts` | reclassified | 3 | yes | runs the same in QuickJS (3 cases), but its runtime graph reaches lib/desktop.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `sync/session-read-directory.ts` | reclassified | 8 | yes | runs the same in QuickJS (8 cases), but its runtime graph reaches lib/vscodeBootstrap.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `sync/session-reconnect-recovery.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/session-records.ts` | passed | 10 |  |  |
| `sync/session-request-hooks.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/session-status-recovery.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/session-take-over.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/session-title-context.ts` | reclassified | 0 | yes | no runnable test: lib/sessionTitle.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/session-title-generation.ts` | reclassified | 0 | yes | no runnable test: lib/sessionTitle.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/session-todos-sync.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/session-turn-duration.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/session-ui-store.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/session-unread.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/session-warming-sync.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/session-worktree-store.ts` | passed | 3 |  |  |
| `sync/share-answer-toast.ts` | reclassified | 0 | yes | b: its graph imports @base-ui/react/direction-provider, react/jsx-dev-runtime, sonner |
| `sync/space-catalog-sync.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/space-session-project.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/streaming.ts` | reclassified | 12 |  | runs the same in QuickJS (12 cases), but its runtime graph reaches sync/performance-diagnostics.ts, which uses what only a browser has (no-DOM type check: TS2304: Cannot find name 'window'.) |
| `sync/surface-notifications.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/sync-catalog-refresh.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/sync-context.tsx` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/sync-control-events.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/sync-event-dispatch.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/sync-refs.ts` | reclassified | 0 | yes | no runnable test: components/layout/openGuestFrameSurface.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/sync-request-notifications.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/sync-watchdog-policy.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `sync/transcript-cache.ts` | reclassified | 0 | yes | no runnable test: sync/session-message-loader.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/transcript-cut.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/upstream-stream-follow.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/upstream-stream.ts` | reclassified | 0 |  | no runnable test: sync/event-pipeline.test.ts: graph: imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/use-session-ai-rename.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/use-sync.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/viewed-sessions.ts` | reclassified | 0 | yes | b: its graph imports @aparajita/capacitor-secure-storage, @base-ui/react/direction-provider, @capacitor/app, @capacitor/core, @capacitor/push-notifications, @opencode/client, heic2any, react/jsx-dev-runtime, sonner |
| `sync/windowAttachmentDrafts.ts` | reclassified | 0 | yes | no test: needs cases from the source |
| `sync/worktree-topology-cache.ts` | passed | 3 | yes |  |
| `sync/ws-auth-token.ts` | reclassified | 0 | yes | no test: needs cases from the source |
