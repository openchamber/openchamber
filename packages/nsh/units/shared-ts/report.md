517 modules: 350 passed, 0 failed, 167 reclassified. 1113 test files, 507 ran in QuickJS. Bun 46.0 s, nsh test 1.3 s, types 19.1 s.

| Module | Verdict | Cases | `@/` | Reason |
|---|---|---:|---|---|
| `components/chat/composer/input/createComposerSubmitErrorMessage.ts` | reclassified | 9 |  | runs the same in QuickJS (9 cases), but its type graph reaches lib/i18n/context.tsx, whose types fail without the DOM library: TS2322: Type '({ children }: { children: ReactNode; }) => Element' is not assignable to type 'FC<{ children: ReactNode; }>'. |
| `components/chat/engine/placeChildren.ts` | reclassified | 11 |  | runs the same in QuickJS (11 cases), but its types fail without the DOM library: TS2304: Cannot find name 'Node'. |
| `components/chat/engine/rowHeightMemory.ts` | passed | 9 |  |  |
| `components/chat/engine/transcriptAnchor.ts` | passed | 6 |  |  |
| `components/chat/engine/transcriptWindow.ts` | reclassified | 3 |  | runs the same in QuickJS (3 cases), but its types fail without the DOM library: TS2304: Cannot find name 'HTMLElement'. |
| `components/chat/lib/scroll/scrollGaps.ts` | passed | 1 |  |  |
| `components/chat/lib/scroll/timelineScrollAnchoring.ts` | passed | 5 |  |  |
| `components/chat/lib/turns/activityRows.ts` | passed | 10 |  |  |
| `components/chat/lib/turns/applyRetryOverlay.ts` | reclassified | 18 |  | runs the same in QuickJS (18 cases), but its type graph reaches components/chat/timeline/types.ts, whose types fail without the DOM library: TS2304: Cannot find name 'ScrollBehavior'. |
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
| `components/chat/message/pageQuoteBridge.ts` | reclassified | 5 |  | runs the same in QuickJS (5 cases), but its types fail without the DOM library: TS2304: Cannot find name 'DOMRect'. |
| `components/chat/message/parts/assistantTextVisibility.ts` | reclassified | 4 | yes | runs the same in QuickJS (4 cases), but its type graph reaches components/chat/message/types.ts, whose types fail without the DOM library: TS2304: Cannot find name 'HTMLElement'. |
| `components/chat/message/parts/backgroundSubagentPart.ts` | passed | 4 |  |  |
| `components/chat/message/parts/generatedImageDestination.ts` | passed | 2 |  |  |
| `components/chat/message/parts/generatedJsonResult.ts` | passed | 3 |  |  |
| `components/chat/message/parts/reasoningPresentation.ts` | passed | 1 | yes |  |
| `components/chat/message/parts/taskSessionIdParser.ts` | passed | 15 |  |  |
| `components/chat/message/parts/toolRow/shellCommandPreview.ts` | passed | 8 | yes |  |
| `components/chat/message/parts/toolRow/toolPaths.ts` | passed | 26 |  |  |
| `components/chat/message/renderCompare.ts` | passed | 12 | yes |  |
| `components/chat/message/replyProse.ts` | reclassified | 5 |  | runs the same in QuickJS (5 cases), but its types fail without the DOM library: TS2812: Property 'querySelectorAll' does not exist on type 'HTMLElement'. Try changing the 'lib' compiler option to include 'dom'. |
| `components/chat/message/selectionMenuPosition.ts` | passed | 13 |  |  |
| `components/chat/message/shellCommandOf.ts` | passed | 10 |  |  |
| `components/chat/message/steerOutlinePath.ts` | reclassified | 11 |  | runs the same in QuickJS (11 cases), but its type graph reaches hooks/useRoundedBox.ts, whose types fail without the DOM library: TS2304: Cannot find name 'getComputedStyle'. |
| `components/chat/sessionErrorNoticeState.ts` | passed | 11 |  |  |
| `components/icon/directionalIcons.ts` | passed | 3 |  |  |
| `components/ui/busyDotPhase.ts` | passed | 6 |  |  |
| `lib/markdownText.ts` | passed | 11 |  |  |
| `lib/messages/terminalContext.ts` | passed | 3 |  |  |
| `lib/opencode/background-result.ts` | passed | 17 |  |  |
| `sync/session-error-log.ts` | passed | 6 |  |  |
| `components/chat/work-status/contextUsage.ts` | passed | 16 | yes |  |
| `components/chat/work-status/draftKnowledge.ts` | reclassified | 2 |  | runs the same in QuickJS (2 cases), but its type graph reaches lib/runtime-fetch.ts, whose types fail without the DOM library: TS2304: Cannot find name 'window'. |
| `components/chat/work-status/limitResetPlacement.ts` | reclassified | 2 |  | runs the same in QuickJS (2 cases), but its type graph reaches stores/useQuotaStore.ts, whose types fail without the DOM library: TS7017: Element implicitly has an 'any' type because type 'typeof globalThis' has no index signature. |
| `components/chat/work-status/prChecks.ts` | reclassified | 10 |  | runs the same in QuickJS (10 cases), but its type graph reaches lib/i18n/context.tsx, whose types fail without the DOM library: TS2322: Type '({ children }: { children: ReactNode; }) => Element' is not assignable to type 'FC<{ children: ReactNode; }>'. |
| `components/chat/work-status/prRowTarget.ts` | passed | 10 |  |  |
| `components/chat/work-status/sessionCostLevel.ts` | passed | 16 |  |  |
| `components/chat/work-status/subagentCost.ts` | passed | 6 |  |  |
| `components/chat/work-status/usageHeadline.ts` | reclassified | 23 | yes | runs the same in QuickJS (23 cases), but its type graph reaches stores/useQuotaStore.ts, whose types fail without the DOM library: TS7017: Element implicitly has an 'any' type because type 'typeof globalThis' has no index signature. |
| `components/chat/work-status/usageValueTone.ts` | passed | 2 |  |  |
| `components/layout/headerIconButtonClass.ts` | passed | 2 |  |  |
| `components/layout/sessionTabReveal.ts` | passed | 6 |  |  |
| `sync/session-cost-tree.ts` | passed | 19 |  |  |
| `components/layout/fileTreeDragClick.ts` | passed | 10 |  |  |
| `components/layout/fileTreeRows.ts` | passed | 6 |  |  |
| `components/session/sidebar/list/registeredContextDirectories.ts` | passed | 6 |  |  |
| `components/session/sidebar/pages/sidebarPageOrder.ts` | passed | 5 |  |  |
| `components/session/sidebar/prStatusLabel.ts` | reclassified | 43 | yes | runs the same in QuickJS (43 cases), but its type graph reaches stores/useGitHubPrStatusStore.ts, whose types fail without the DOM library: TS2304: Cannot find name 'window'. |
| `components/session/sidebar/projects/archiveAllSessions.ts` | reclassified | 5 |  | runs the same in QuickJS (5 cases), but its type graph reaches stores/useSessionDraftsStore.ts, whose types fail without the DOM library: TS2304: Cannot find name 'FileReader'. |
| `components/session/sidebar/projects/pinnedZoneHeader.ts` | reclassified | 5 |  | runs the same in QuickJS (5 cases), but its types fail without the DOM library: TS2812: Property 'querySelector' does not exist on type 'HTMLElement'. Try changing the 'lib' compiler option to include 'dom'. |
| `components/session/sidebar/projects/sectionDrag.ts` | reclassified | 3 |  | runs the same in QuickJS (3 cases), but its type graph reaches stores/useSessionFoldersStore.ts, whose types fail without the DOM library: TS2304: Cannot find name 'Storage'. |
| `components/session/sidebar/projects/sessionProjectActionContext.ts` | passed | 3 |  |  |
| `components/session/sidebar/projects/sessionProjectRender.ts` | reclassified | 15 |  | runs the same in QuickJS (15 cases), but its type graph reaches stores/useSessionDraftsStore.ts, whose types fail without the DOM library: TS2304: Cannot find name 'FileReader'. |
| `components/session/sidebar/projects/zoneHeaderHosts.ts` | reclassified | 5 |  | runs the same in QuickJS (5 cases), but its types fail without the DOM library: TS2812: Property 'querySelectorAll' does not exist on type 'Element'. Try changing the 'lib' compiler option to include 'dom'. |
| `components/session/sidebar/recent/activitySections.ts` | reclassified | 2 |  | runs the same in QuickJS (2 cases), but its type graph reaches lib/utils.ts, whose types fail without the DOM library: TS2304: Cannot find name 'navigator'. |
| `components/session/sidebar/sessionSidebarActivityLabels.ts` | reclassified | 6 |  | runs the same in QuickJS (6 cases), but its type graph reaches stores/useSessionFoldersStore.ts, whose types fail without the DOM library: TS2304: Cannot find name 'Storage'. |
| `components/session/sidebar/sessionSidebarDisclosure.ts` | reclassified | 10 |  | runs the same in QuickJS (10 cases), but its type graph reaches stores/useSessionFoldersStore.ts, whose types fail without the DOM library: TS2304: Cannot find name 'Storage'. |
| `components/session/sidebar/sessionSidebarEntries.ts` | reclassified | 24 |  | runs the same in QuickJS (24 cases), but its type graph reaches stores/useSessionDraftsStore.ts, whose types fail without the DOM library: TS2304: Cannot find name 'FileReader'. |
| `components/session/sidebar/sessionSidebarZoneRuns.ts` | passed | 8 |  |  |
| `components/session/sidebar/sessions/rowPlace.ts` | reclassified | 6 |  | runs the same in QuickJS (6 cases), but its type graph reaches stores/useSessionDraftsStore.ts, whose types fail without the DOM library: TS2304: Cannot find name 'FileReader'. |
| `components/session/sidebar/sessions/sessionPrSummaries.ts` | reclassified | 15 | yes | runs the same in QuickJS (15 cases), but its type graph reaches stores/useGitHubPrStatusStore.ts, whose types fail without the DOM library: TS2304: Cannot find name 'window'. |
| `components/session/sidebar/sessions/sessionRowActionEvents.ts` | passed | 2 |  |  |
| `components/session/sidebar/sessions/sessionTreeGeometry.ts` | passed | 5 | yes |  |
| `components/session/sidebar/test-utils/testDom.ts` | reclassified | 4 |  | runs the same in QuickJS (4 cases), but its types fail without the DOM library: TS2304: Cannot find name 'Storage'. |
| `components/session/sidebar/worktreeDiscoveryForce.ts` | reclassified | 7 |  | runs the same in QuickJS (7 cases), but its type graph reaches lib/settings/registry.ts, whose types fail without the DOM library: TS7017: Element implicitly has an 'any' type because type 'typeof globalThis' has no index signature. |
| `components/session/sidebar/worktreeIndex.ts` | reclassified | 6 | yes | runs the same in QuickJS (6 cases), but its type graph reaches lib/settings/registry.ts, whose types fail without the DOM library: TS7017: Element implicitly has an 'any' type because type 'typeof globalThis' has no index signature. |
| `lib/sidebarRetainedSessions.ts` | passed | 5 |  |  |
| `sync/session-action-failures.ts` | passed | 2 |  |  |
| `lib/permissionSafetyHold.ts` | passed | 2 |  |  |
| `lib/permissions/editModeColors.ts` | passed | 5 |  |  |
| `sync/permission-toast.ts` | passed | 2 | yes |  |
| `components/chat/column/chatScrollStyle.ts` | passed | 1 |  |  |
| `components/chat/composer/editor/documentEdits.ts` | passed | 9 |  |  |
| `components/chat/composer/editor/heightLimit.ts` | passed | 9 |  |  |
| `components/chat/composer/editor/viewStore.ts` | reclassified | 2 |  | runs the same in QuickJS (2 cases), but its type graph reaches components/chat/composer/editor/ComposerEditor.tsx, whose types fail without the DOM library: TS7017: Element implicitly has an 'any' type because type 'typeof globalThis' has no index signature. |
| `components/chat/composer/input/composerInputLimits.ts` | passed | 1 |  |  |
| `components/chat/composer/keyboardPolicy.ts` | passed | 58 |  |  |
| `components/chat/composer/language/mentions.ts` | passed | 38 |  |  |
| `components/chat/composer/language/paths.ts` | passed | 17 |  |  |
| `components/chat/composer/language/prefixTokens.ts` | passed | 32 |  |  |
| `components/chat/composer/largeTextPasteOffer.ts` | passed | 6 |  |  |
| `components/chat/composer/state/composerInsetReaders.ts` | reclassified | 7 |  | runs the same in QuickJS (7 cases), but its types fail without the DOM library: TS2812: Property 'style' does not exist on type 'HTMLElement'. Try changing the 'lib' compiler option to include 'dom'. |
| `components/chat/composer/state/composerTailInset.ts` | reclassified | 6 |  | runs the same in QuickJS (6 cases), but its types fail without the DOM library: TS2304: Cannot find name 'HTMLElement'. |
| `components/chat/composer/state/mentionCompletion.ts` | passed | 10 |  |  |
| `components/chat/composer/submit/forkCommand.ts` | reclassified | 5 |  | runs the same in QuickJS (5 cases), but its type graph reaches stores/utils/safeStorage.ts, whose types fail without the DOM library: TS2304: Cannot find name 'Storage'. |
| `components/chat/composer/submit/guestCommands.ts` | reclassified | 3 |  | runs the same in QuickJS (3 cases), but its type graph reaches lib/guests/commands.ts, whose types fail without the DOM library: TS5097: An import path can only end with a '.ts' extension when 'allowImportingTsExtensions' is enabled. |
| `components/chat/composer/submit/slashCommands.ts` | reclassified | 25 |  | runs the same in QuickJS (25 cases), but its type graph reaches lib/i18n/context.tsx, whose types fail without the DOM library: TS2322: Type '({ children }: { children: ReactNode; }) => Element' is not assignable to type 'FC<{ children: ReactNode; }>'. |
| `components/chat/composer/text.ts` | passed | 100 |  |  |
| `components/chat/composer/ui/contextRowFold.ts` | passed | 5 |  |  |
| `components/chat/composerHighlight.ts` | passed | 56 |  |  |
| `components/chat/draftStarterFit.ts` | passed | 9 |  |  |
| `components/chat/fileMentionAutocompleteState.ts` | passed | 5 |  |  |
| `components/chat/fileMentionResults.ts` | reclassified | 11 | yes | runs the same in QuickJS (11 cases), but its type graph reaches lib/opencode/client.ts, whose types fail without the DOM library: TS2339: Property 'env' does not exist on type 'ImportMeta'. |
| `components/chat/formCardState.ts` | passed | 19 |  |  |
| `components/chat/formSerializers.ts` | passed | 5 |  |  |
| `components/chat/formTextareaSizing.ts` | passed | 1 |  |  |
| `components/chat/lib/holdPendingSynthetic.ts` | passed | 4 |  |  |
| `components/chat/lib/streamTextCommit.ts` | passed | 12 | yes |  |
| `components/chat/machinePlaceLabel.ts` | reclassified | 7 |  | runs the same in QuickJS (7 cases), but its type graph reaches lib/i18n/context.tsx, whose types fail without the DOM library: TS2322: Type '({ children }: { children: ReactNode; }) => Element' is not assignable to type 'FC<{ children: ReactNode; }>'. |
| `components/chat/markdown/codeBlockHtml.ts` | passed | 16 |  |  |
| `components/chat/markdown/highlightResultCache.ts` | passed | 4 |  |  |
| `components/chat/markdown/markdownAlertPresentation.ts` | reclassified | 2 |  | runs the same in QuickJS (2 cases), but its type graph reaches lib/i18n/context.tsx, whose types fail without the DOM library: TS2322: Type '({ children }: { children: ReactNode; }) => Element' is not assignable to type 'FC<{ children: ReactNode; }>'. |
| `components/chat/markdown/markdownSyntaxVars.ts` | passed | 5 | yes |  |
| `components/chat/markdown/markdownVideo.ts` | passed | 40 |  |  |
| `components/chat/markdown/rehypeTextDirection.ts` | passed | 18 | yes |  |
| `components/chat/markdown/remarkAlerts.ts` | reclassified | 28 |  | runs the same in QuickJS (28 cases), but its types fail without the DOM library: TS2339: Property 'hProperties' does not exist on type 'BlockquoteData'. |
| `components/chat/markdown/remarkDisclosures.ts` | passed | 17 |  |  |
| `components/chat/markdown/remarkMathCompatibility.ts` | reclassified | 20 |  | runs the same in QuickJS (20 cases), but its types fail without the DOM library: TS2339: Property 'hChildren' does not exist on type 'MathData'. |
| `components/chat/markdown/selectionRange.ts` | reclassified | 0 |  | no runnable test: components/chat/markdown/selectionRange.test.ts: graph: imports happy-dom |
| `components/chat/mobileControlsUtils.ts` | passed | 7 | yes |  |
| `components/chat/quoteNavigation.ts` | reclassified | 2 |  | runs the same in QuickJS (2 cases), but its types fail without the DOM library: TS2304: Cannot find name 'ScrollBehavior'. |
| `components/chat/revertedMessageDockState.ts` | reclassified | 4 | yes | runs the same in QuickJS (4 cases), but its type graph reaches lib/opencode/client.ts, whose types fail without the DOM library: TS2339: Property 'env' does not exist on type 'ImportMeta'. |
| `components/chat/sharePages/received/status.ts` | reclassified | 11 |  | runs the same in QuickJS (11 cases), but its type graph reaches lib/i18n/context.tsx, whose types fail without the DOM library: TS2322: Type '({ children }: { children: ReactNode; }) => Element' is not assignable to type 'FC<{ children: ReactNode; }>'. |
| `components/chat/timeline/emptyCollections.ts` | passed | 1 |  |  |
| `components/chat/timeline/liveTailStore.ts` | reclassified | 4 |  | runs the same in QuickJS (4 cases), but its type graph reaches components/chat/timeline/types.ts, whose types fail without the DOM library: TS2304: Cannot find name 'ScrollBehavior'. |
| `components/chat/timeline/messageRole.ts` | passed | 7 |  |  |
| `components/chat/timelineRevealGate.ts` | passed | 11 |  |  |
| `components/chat/todoStatus.ts` | passed | 4 |  |  |
| `components/chat/uiBlocks/axisTicks.ts` | passed | 5 |  |  |
| `components/chat/uiBlocks/danglingCall.ts` | passed | 37 |  |  |
| `components/chat/uiBlocks/strayQuote.ts` | reclassified | 27 |  | runs the same in QuickJS (27 cases), but its type graph reaches lib/i18n/runtime.ts, whose types fail without the DOM library: TS2812: Property 'closest' does not exist on type 'Element'. Try changing the 'lib' compiler option to include 'dom'. |
| `components/chat/waitPresentation.ts` | reclassified | 4 |  | runs the same in QuickJS (4 cases), but its type graph reaches lib/i18n/context.tsx, whose types fail without the DOM library: TS2322: Type '({ children }: { children: ReactNode; }) => Element' is not assignable to type 'FC<{ children: ReactNode; }>'. |
| `lib/contextWindow/ownerComposer.ts` | reclassified | 5 |  | runs the same in QuickJS (5 cases), but its type graph reaches lib/settings/registry.ts, whose types fail without the DOM library: TS7017: Element implicitly has an 'any' type because type 'typeof globalThis' has no index signature. |
| `lib/draftStarters.ts` | reclassified | 26 |  | runs the same in QuickJS (26 cases), but its type graph reaches lib/i18n/context.tsx, whose types fail without the DOM library: TS2322: Type '({ children }: { children: ReactNode; }) => Element' is not assignable to type 'FC<{ children: ReactNode; }>'. |
| `lib/guests/attach-text.ts` | passed | 3 |  |  |
| `lib/messageFreshness.ts` | passed | 6 |  |  |
| `lib/messages/agentMentions.ts` | passed | 18 |  |  |
| `lib/messages/latestReply.ts` | passed | 8 |  |  |
| `lib/messages/queuedMessagePreview.ts` | reclassified | 4 |  | runs the same in QuickJS (4 cases), but its type graph reaches stores/useInputHistoryStore.ts, whose types fail without the DOM library: TS2304: Cannot find name 'Storage'. |
| `lib/messages/userModelChoice.ts` | passed | 11 |  |  |
| `lib/modelMetadata.ts` | passed | 9 |  |  |
| `lib/modelRefs.ts` | reclassified | 4 | yes | runs the same in QuickJS (4 cases), but its type graph reaches lib/customProviderLogos.ts, whose types fail without the DOM library: TS2304: Cannot find name 'FileReader'. |
| `lib/opencode/location-errors.ts` | passed | 6 |  |  |
| `lib/received-pages/answerLimits.ts` | passed | 1 |  |  |
| `lib/received-pages/phoneIds.ts` | passed | 9 |  |  |
| `lib/shiki/languageRelatives.ts` | passed | 3 |  |  |
| `lib/skillMentionInstruction.ts` | passed | 4 |  |  |
| `lib/theme/syntax.ts` | passed | 5 |  |  |
| `lib/userSendAnimation.ts` | passed | 5 |  |  |
| `lib/workflows/resultModel.ts` | passed | 4 |  |  |
| `lib/worktrees/pendingDraftWorktree.ts` | passed | 12 |  |  |
| `stores/types/sessionTypes.ts` | passed | 4 |  |  |
| `sync/eviction.ts` | reclassified | 15 |  | runs the same in QuickJS (15 cases), but its type graph reaches lib/opencode/client.ts, whose types fail without the DOM library: TS2339: Property 'env' does not exist on type 'ImportMeta'. |
| `sync/message-ordering.ts` | passed | 7 |  |  |
| `sync/scoped-blocking-requests.ts` | passed | 3 |  |  |
| `sync/unanswered-prompt.ts` | passed | 3 |  |  |
| `components/sections/account/accountFailure.ts` | reclassified | 7 |  | runs the same in QuickJS (7 cases), but its type graph reaches lib/i18n/context.tsx, whose types fail without the DOM library: TS2322: Type '({ children }: { children: ReactNode; }) => Element' is not assignable to type 'FC<{ children: ReactNode; }>'. |
| `components/sections/account/machineConnectProblem.ts` | reclassified | 8 |  | runs the same in QuickJS (8 cases), but its type graph reaches lib/i18n/context.tsx, whose types fail without the DOM library: TS2322: Type '({ children }: { children: ReactNode; }) => Element' is not assignable to type 'FC<{ children: ReactNode; }>'. |
| `components/sections/account/storage/keysProblem.ts` | reclassified | 9 |  | runs the same in QuickJS (9 cases), but its type graph reaches lib/openchamberEvents.ts, whose types fail without the DOM library: TS2304: Cannot find name 'EventSource'. |
| `components/sections/agents/agentFormBaseline.ts` | reclassified | 13 |  | runs the same in QuickJS (13 cases), but its type graph reaches stores/useAgentsStore.ts, whose types fail without the DOM library: TS2304: Cannot find name 'window'. |
| `components/sections/agents/agentPermissionModel.ts` | reclassified | 22 |  | runs the same in QuickJS (22 cases), but its type graph reaches stores/useAgentsStore.ts, whose types fail without the DOM library: TS2304: Cannot find name 'window'. |
| `components/sections/behavior/behaviorPrompt.ts` | passed | 5 |  |  |
| `components/sections/extensions/extensionToasts.ts` | reclassified | 30 |  | runs the same in QuickJS (30 cases), but its type graph reaches lib/guests/install.ts, whose types fail without the DOM library: TS5097: An import path can only end with a '.ts' extension when 'allowImportingTsExtensions' is enabled. |
| `components/sections/integrations/trackerSettingsCopy.ts` | reclassified | 6 |  | runs the same in QuickJS (6 cases), but its type graph reaches lib/i18n/context.tsx, whose types fail without the DOM library: TS2322: Type '({ children }: { children: ReactNode; }) => Element' is not assignable to type 'FC<{ children: ReactNode; }>'. |
| `components/sections/machines/machine-rows.ts` | reclassified | 6 |  | runs the same in QuickJS (6 cases), but its type graph reaches lib/desktopHosts.ts, whose types fail without the DOM library: TS2304: Cannot find name 'JsonWebKey'. |
| `components/sections/machines/satellite-readiness.ts` | reclassified | 2 |  | runs the same in QuickJS (2 cases), but its type graph reaches lib/runtime-fetch.ts, whose types fail without the DOM library: TS2304: Cannot find name 'window'. |
| `components/sections/mcp/mcpDraft.ts` | reclassified | 20 |  | runs the same in QuickJS (20 cases), but its type graph reaches stores/utils/safeStorage.ts, whose types fail without the DOM library: TS2304: Cannot find name 'Storage'. |
| `components/sections/mcp/mcpOAuthIntegration.ts` | passed | 3 |  |  |
| `components/sections/mcp/parseShellCommand.ts` | passed | 15 |  |  |
| `components/sections/openchamber/doneHintSwitch.ts` | passed | 3 |  |  |
| `components/sections/openchamber/spacePlacesDisk.ts` | reclassified | 3 |  | runs the same in QuickJS (3 cases), but its type graph reaches lib/runtime-fetch.ts, whose types fail without the DOM library: TS2304: Cannot find name 'window'. |
| `components/sections/plugins/pluginDisplayName.ts` | passed | 4 |  |  |
| `components/sections/projects/projectSetupModel.ts` | reclassified | 13 | yes | runs the same in QuickJS (13 cases), but its type graph reaches lib/runtime-fetch.ts, whose types fail without the DOM library: TS2304: Cannot find name 'window'. |
| `components/sections/providers/custom-provider-package.ts` | passed | 9 |  |  |
| `components/sections/providers/model-capabilities.ts` | passed | 11 |  |  |
| `components/sections/providers/model-numbers.ts` | reclassified | 35 |  | runs the same in QuickJS (35 cases), but its type graph reaches lib/i18n/context.tsx, whose types fail without the DOM library: TS2322: Type '({ children }: { children: ReactNode; }) => Element' is not assignable to type 'FC<{ children: ReactNode; }>'. |
| `components/sections/skills/catalog/skillCatalogUrl.ts` | reclassified | 4 |  | runs the same in QuickJS (4 cases), but its type graph reaches lib/settings/registry.ts, whose types fail without the DOM library: TS7017: Element implicitly has an 'any' type because type 'typeof globalThis' has no index signature. |
| `components/sections/skills/skillLocations.ts` | reclassified | 24 |  | runs the same in QuickJS (24 cases), but its type graph reaches stores/useSkillsStore.ts, whose types fail without the DOM library: TS2304: Cannot find name 'window'. |
| `lib/account/planMerge.ts` | reclassified | 11 |  | runs the same in QuickJS (11 cases), but its type graph reaches lib/openchamberEvents.ts, whose types fail without the DOM library: TS2304: Cannot find name 'EventSource'. |
| `lib/account/safetyLink.ts` | passed | 2 |  |  |
| `lib/account/syncKinds.ts` | reclassified | 5 |  | runs the same in QuickJS (5 cases), but its type graph reaches lib/i18n/context.tsx, whose types fail without the DOM library: TS2322: Type '({ children }: { children: ReactNode; }) => Element' is not assignable to type 'FC<{ children: ReactNode; }>'. |
| `lib/codemirror/vimMappings.ts` | passed | 3 |  |  |
| `lib/guests/request-failure.ts` | reclassified | 4 |  | runs the same in QuickJS (4 cases), but its type graph reaches lib/i18n/context.tsx, whose types fail without the DOM library: TS2322: Type '({ children }: { children: ReactNode; }) => Element' is not assignable to type 'FC<{ children: ReactNode; }>'. |
| `lib/guests/session-event-labels.ts` | reclassified | 2 |  | runs the same in QuickJS (2 cases), but its type graph reaches lib/i18n/context.tsx, whose types fail without the DOM library: TS2322: Type '({ children }: { children: ReactNode; }) => Element' is not assignable to type 'FC<{ children: ReactNode; }>'. |
| `lib/inputHistoryScope.ts` | passed | 6 |  |  |
| `lib/modelIdentifier.ts` | passed | 31 |  |  |
| `lib/opencode/providerDisplayName.ts` | passed | 5 |  |  |
| `lib/settings/search-chat-activity.ts` | reclassified | 2 |  | runs the same in QuickJS (2 cases), but its type graph reaches lib/platform.ts, whose types fail without the DOM library: TS2304: Cannot find name 'navigator'. |
| `lib/settings/search-chat-sending.ts` | reclassified | 2 |  | runs the same in QuickJS (2 cases), but its type graph reaches lib/platform.ts, whose types fail without the DOM library: TS2304: Cannot find name 'navigator'. |
| `lib/settings/search-classification.ts` | reclassified | 2 |  | runs the same in QuickJS (2 cases), but its type graph reaches lib/platform.ts, whose types fail without the DOM library: TS2304: Cannot find name 'navigator'. |
| `lib/settings/search-general-environment.ts` | reclassified | 2 |  | runs the same in QuickJS (2 cases), but its type graph reaches lib/platform.ts, whose types fail without the DOM library: TS2304: Cannot find name 'navigator'. |
| `lib/settings/search-panel-sides.ts` | reclassified | 2 |  | runs the same in QuickJS (2 cases), but its type graph reaches lib/platform.ts, whose types fail without the DOM library: TS2304: Cannot find name 'navigator'. |
| `lib/settings/search-project-data.ts` | reclassified | 2 |  | runs the same in QuickJS (2 cases), but its type graph reaches lib/platform.ts, whose types fail without the DOM library: TS2304: Cannot find name 'navigator'. |
| `lib/settings/search-remote-machines.ts` | reclassified | 2 |  | runs the same in QuickJS (2 cases), but its type graph reaches lib/platform.ts, whose types fail without the DOM library: TS2304: Cannot find name 'navigator'. |
| `lib/settings/search-session-limits.ts` | reclassified | 4 |  | runs the same in QuickJS (4 cases), but its type graph reaches lib/platform.ts, whose types fail without the DOM library: TS2304: Cannot find name 'navigator'. |
| `lib/settings/search-sidebar-sessions.ts` | reclassified | 2 |  | runs the same in QuickJS (2 cases), but its type graph reaches lib/platform.ts, whose types fail without the DOM library: TS2304: Cannot find name 'navigator'. |
| `lib/settings/search-skills.ts` | reclassified | 2 |  | runs the same in QuickJS (2 cases), but its type graph reaches lib/platform.ts, whose types fail without the DOM library: TS2304: Cannot find name 'navigator'. |
| `lib/theme/themes/prColors.ts` | passed | 6 |  |  |
| `lib/theme/vscode/adapt.ts` | reclassified | 8 |  | runs the same in QuickJS (8 cases), but its type graph reaches lib/theme/vscode/adapter.ts, whose types fail without the DOM library: TS2304: Cannot find name 'window'. |
| `sync/server-connect.ts` | passed | 5 |  |  |
| `sync/stream-gap.ts` | passed | 3 |  |  |
| `components/sourceControl/providerIconSprite.ts` | passed | 14 | yes |  |
| `components/views/diffFind/findDiffBatch.ts` | reclassified | 4 |  | runs the same in QuickJS (4 cases), but its type graph reaches lib/settings/registry.ts, whose types fail without the DOM library: TS7017: Element implicitly has an 'any' type because type 'typeof globalThis' has no index signature. |
| `components/views/diffPatchUtils.ts` | passed | 3 |  |  |
| `components/views/diffScrollAnchor.ts` | passed | 3 |  |  |
| `components/views/diffView/diffContextLines.ts` | passed | 1 |  |  |
| `components/views/git/baseBranch.ts` | passed | 24 |  |  |
| `components/views/git/branchName.ts` | passed | 16 |  |  |
| `components/views/git/changeStatus.ts` | reclassified | 14 |  | runs the same in QuickJS (14 cases), but its type graph reaches lib/settings/registry.ts, whose types fail without the DOM library: TS7017: Element implicitly has an 'any' type because type 'typeof globalThis' has no index signature. |
| `components/views/git/dirtySwitchPushTarget.ts` | passed | 4 |  |  |
| `components/views/git/gitIndexMutationQueue.ts` | passed | 4 |  |  |
| `components/views/git/gitInitialization.ts` | passed | 3 |  |  |
| `components/views/git/gitPanelHeaderFit.ts` | passed | 1 |  |  |
| `components/views/git/gitRequestErrorMessage.ts` | reclassified | 2 | yes | runs the same in QuickJS (2 cases), but its type graph reaches lib/settings/registry.ts, whose types fail without the DOM library: TS7017: Element implicitly has an 'any' type because type 'typeof globalThis' has no index signature. |
| `components/views/git/pullRequestSelection.ts` | reclassified | 7 |  | runs the same in QuickJS (7 cases), but its type graph reaches lib/runtime-switch.ts, whose types fail without the DOM library: TS2304: Cannot find name 'window'. |
| `components/views/git/sourceControlMutationOutcome.ts` | passed | 4 |  |  |
| `components/views/git/workingChangeGroups.ts` | reclassified | 11 |  | runs the same in QuickJS (11 cases), but its type graph reaches components/views/git/ChangesPanel.tsx, whose types fail without the DOM library: TS2322: Type '({ groups, hiddenGroups, rowsBefore, rowsAfter, revertIn, diffStats, revertingPaths, isRevertingAll, headerBackgroundClassName, scrollSurface, onV |
| `components/views/git/workingCommentOrigins.ts` | reclassified | 1 |  | runs the same in QuickJS (1 cases), but its type graph reaches lib/runtime-switch.ts, whose types fail without the DOM library: TS2304: Cannot find name 'window'. |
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
| `lib/gitPushEvents.ts` | passed | 12 |  |  |
| `lib/gitRepositoryUnreadable.ts` | passed | 6 |  |  |
| `lib/gitStatusInvalidation.ts` | passed | 4 |  |  |
| `lib/reviewedFiles.ts` | passed | 28 | yes |  |
| `lib/source-control/changeRequestCopy.ts` | reclassified | 2 |  | runs the same in QuickJS (2 cases), but its type graph reaches lib/i18n/context.tsx, whose types fail without the DOM library: TS2322: Type '({ children }: { children: ReactNode; }) => Element' is not assignable to type 'FC<{ children: ReactNode; }>'. |
| `lib/source-control/prVisualState.ts` | passed | 4 |  |  |
| `lib/source-control/projectPath.ts` | passed | 8 |  |  |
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
| `components/views/files/fileTreeStatus.ts` | reclassified | 2 |  | runs the same in QuickJS (2 cases), but its type graph reaches lib/settings/registry.ts, whose types fail without the DOM library: TS7017: Element implicitly has an 'any' type because type 'typeof globalThis' has no index signature. |
| `components/views/files/gitBaselineTarget.ts` | passed | 8 | yes |  |
| `components/views/files/previews/artifactMeta.ts` | passed | 14 |  |  |
| `components/views/files/previews/cellTraces.ts` | passed | 9 |  |  |
| `components/views/files/previews/delimitedText.ts` | passed | 24 |  |  |
| `components/views/files/previews/imageZoom.ts` | passed | 10 |  |  |
| `components/views/files/previews/pdfZoom.ts` | passed | 11 |  |  |
| `components/views/files/previews/tableDelimiter.ts` | passed | 24 |  |  |
| `components/views/files/previews/tableHistory.ts` | passed | 7 |  |  |
| `components/views/files/previews/workbook/formulaText.ts` | passed | 58 |  |  |
| `components/views/files/previews/workbook/model.ts` | passed | 16 |  |  |
| `components/views/files/uploadFailure.ts` | reclassified | 8 |  | runs the same in QuickJS (8 cases), but its type graph reaches lib/settings/registry.ts, whose types fail without the DOM library: TS7017: Element implicitly has an 'any' type because type 'typeof globalThis' has no index signature. |
| `lib/api/files-api.ts` | reclassified | 4 |  | runs the same in QuickJS (4 cases), but its type graph reaches lib/settings/registry.ts, whose types fail without the DOM library: TS7017: Element implicitly has an 'any' type because type 'typeof globalThis' has no index signature. |
| `lib/fileContentInvalidation.ts` | passed | 2 |  |  |
| `lib/fileEditorAutosave.ts` | passed | 9 |  |  |
| `lib/fileOpenLimits.ts` | passed | 12 |  |  |
| `lib/fileTypeIconIds.ts` | passed | 4 |  |  |
| `lib/guests/popovers.ts` | reclassified | 22 |  | runs the same in QuickJS (22 cases), but its types fail without the DOM library: TS2812: Property 'isConnected' does not exist on type 'HTMLIFrameElement'. Try changing the 'lib' compiler option to include 'dom'. |
| `lib/guests/surface-viewers.ts` | passed | 7 |  |  |
| `lib/guests/tracker-reads.ts` | passed | 15 |  |  |
| `components/terminal/terminalChunkReplay.ts` | reclassified | 6 |  | runs the same in QuickJS (6 cases), but its type graph reaches stores/useTerminalStore.ts, whose types fail without the DOM library: TS2304: Cannot find name 'window'. |
| `lib/ghostty/boxDrawing.ts` | reclassified | 12 |  | runs the same in QuickJS (12 cases), but its types fail without the DOM library: TS2304: Cannot find name 'CanvasGradient'. |
| `lib/ghostty/terminalLinks.ts` | passed | 4 |  |  |
| `lib/terminalInput.ts` | passed | 1 |  |  |
| `lib/terminalShell.ts` | reclassified | 3 |  | runs the same in QuickJS (3 cases), but its type graph reaches lib/settings/registry.ts, whose types fail without the DOM library: TS7017: Element implicitly has an 'any' type because type 'typeof globalThis' has no index signature. |
| `lib/terminalTheme.ts` | reclassified | 6 |  | runs the same in QuickJS (6 cases), but its type graph reaches lib/ghostty/core.ts, whose types fail without the DOM library: TS2344: Type '"altKey" \| "code" \| "ctrlKey" \| "getModifierState" \| "isComposing" \| "key" \| "metaKey" \| "repeat" \| "shiftKey"' does not satisfy the constraint 'k |
| `lib/theme/color.ts` | passed | 24 |  |  |
| `components/session/branchValidationRequests.ts` | passed | 2 |  |  |
| `components/session/directoryExplorerStart.ts` | passed | 18 | yes |  |
| `components/session/prWorktreeConfig.ts` | reclassified | 3 |  | runs the same in QuickJS (3 cases), but its type graph reaches lib/settings/registry.ts, whose types fail without the DOM library: TS7017: Element implicitly has an 'any' type because type 'typeof globalThis' has no index signature. |
| `components/session/project-context/openPlanViews.ts` | passed | 7 |  |  |
| `components/session/project-context/todoList.ts` | reclassified | 16 |  | runs the same in QuickJS (16 cases), but its type graph reaches lib/runtime-fetch.ts, whose types fail without the DOM library: TS2304: Cannot find name 'window'. |
| `components/session/scheduledTasksRequests.ts` | passed | 6 |  |  |
| `components/session/sessionActivityDurationFormat.ts` | reclassified | 14 |  | runs the same in QuickJS (14 cases), but its type graph reaches lib/i18n/context.tsx, whose types fail without the DOM library: TS2322: Type '({ children }: { children: ReactNode; }) => Element' is not assignable to type 'FC<{ children: ReactNode; }>'. |
| `components/session/sessionRenameKeyboard.ts` | reclassified | 7 | yes | runs the same in QuickJS (7 cases), but its types fail without the DOM library: TS2339: Property 'form' does not exist on type 'EventTarget & HTMLInputElement'. |
| `components/session/spaces/spaceActionText.ts` | reclassified | 1 |  | runs the same in QuickJS (1 cases), but its type graph reaches lib/i18n/context.tsx, whose types fail without the DOM library: TS2322: Type '({ children }: { children: ReactNode; }) => Element' is not assignable to type 'FC<{ children: ReactNode; }>'. |
| `components/session/worktreeCreateKeyboard.ts` | reclassified | 9 | yes | runs the same in QuickJS (9 cases), but its type graph reaches lib/ime.ts, whose types fail without the DOM library: TS2339: Property 'isComposing' does not exist on type 'KeyboardEvent'. |
| `lib/agentMemoryBadges.ts` | reclassified | 11 |  | runs the same in QuickJS (11 cases), but its type graph reaches lib/runtime-fetch.ts, whose types fail without the DOM library: TS2304: Cannot find name 'window'. |
| `lib/leadAvatar.ts` | passed | 6 | yes |  |
| `lib/sessionAssistMetadata.ts` | passed | 4 |  |  |
| `lib/sessionBtwMetadata.ts` | passed | 9 | yes |  |
| `lib/sessionFolders/folderScopes.ts` | reclassified | 4 | yes | runs the same in QuickJS (4 cases), but its type graph reaches lib/settings/registry.ts, whose types fail without the DOM library: TS7017: Element implicitly has an 'any' type because type 'typeof globalThis' has no index signature. |
| `lib/sessionGoalMetadata.ts` | passed | 15 |  |  |
| `lib/sessionGoalPresentation.ts` | reclassified | 3 |  | runs the same in QuickJS (3 cases), but its type graph reaches lib/i18n/context.tsx, whose types fail without the DOM library: TS2322: Type '({ children }: { children: ReactNode; }) => Element' is not assignable to type 'FC<{ children: ReactNode; }>'. |
| `lib/sessionGoalTurnLimit.ts` | passed | 1 |  |  |
| `lib/sessionReviewMetadata.ts` | passed | 14 |  |  |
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
| `components/sections/usage/claudeConnection.ts` | reclassified | 1 | yes | runs the same in QuickJS (1 cases), but its type graph reaches stores/useQuotaStore.ts, whose types fail without the DOM library: TS7017: Element implicitly has an 'any' type because type 'typeof globalThis' has no index signature. |
| `components/usage/usageModelSelection.ts` | passed | 9 |  |  |
| `components/views/usage/usageHistoryModel.ts` | reclassified | 6 |  | runs the same in QuickJS (6 cases), but its type graph reaches lib/runtime-fetch.ts, whose types fail without the DOM library: TS2304: Cannot find name 'window'. |
| `components/views/usage/usageStatsFormat.ts` | passed | 8 |  |  |
| `components/views/usage/usageStatsModel.ts` | reclassified | 20 (+2 excluded) |  | runs the same in QuickJS (20 cases), but its type graph reaches lib/opencode/client.ts, whose types fail without the DOM library: TS2339: Property 'env' does not exist on type 'ImportMeta'. |
| `lib/quota/model-families.ts` | reclassified | 15 |  | runs the same in QuickJS (15 cases), but its type graph reaches lib/i18n/context.tsx, whose types fail without the DOM library: TS2322: Type '({ children }: { children: ReactNode; }) => Element' is not assignable to type 'FC<{ children: ReactNode; }>'. |
| `lib/worktrees/mergedWorktreeCleanup.ts` | reclassified | 9 |  | runs the same in QuickJS (9 cases), but its type graph reaches lib/settings/registry.ts, whose types fail without the DOM library: TS7017: Element implicitly has an 'any' type because type 'typeof globalThis' has no index signature. |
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
| `apps/mobileDirtySwitch.ts` | reclassified | 1 |  | runs the same in QuickJS (1 cases), but its type graph reaches lib/settings/registry.ts, whose types fail without the DOM library: TS7017: Element implicitly has an 'any' type because type 'typeof globalThis' has no index signature. |
| `apps/mobileFileRequest.ts` | passed | 6 | yes |  |
| `apps/mobileFilesList.ts` | passed | 4 |  |  |
| `apps/mobilePaths.ts` | passed | 23 | yes |  |
| `apps/mobileSessionTitle.ts` | reclassified | 8 |  | runs the same in QuickJS (8 cases), but its type graph reaches sync/sync-context.tsx, whose types fail without the DOM library: TS2304: Cannot find name 'window'. |
| `apps/mobileSidebar/mobileCurrentRow.ts` | reclassified | 14 |  | runs the same in QuickJS (14 cases), but its type graph reaches stores/useSessionFoldersStore.ts, whose types fail without the DOM library: TS2304: Cannot find name 'Storage'. |
| `apps/mobileSidebar/mobileSidebarGeometry.ts` | passed | 8 |  |  |
| `components/auth/sessionAuthGateState.ts` | passed | 4 |  |  |
| `components/desktop/desktopSshPhase.ts` | reclassified | 32 |  | runs the same in QuickJS (32 cases), but its type graph reaches lib/desktopSsh.ts, whose types fail without the DOM library: TS2304: Cannot find name 'window'. |
| `components/update/openCodeUpdateDedup.ts` | passed | 29 |  |  |
| `lib/account/phonePageGenerations.ts` | passed | 6 |  |  |
| `lib/account/phonePush.ts` | reclassified | 4 |  | runs the same in QuickJS (4 cases), but its type graph reaches apps/mobilePushSealKey.ts, whose types fail without the DOM library: TS2304: Cannot find name 'window'. |
| `lib/mobileWorkspaceTabs.ts` | passed | 10 | yes |  |
| `lib/motion/springs.ts` | passed | 14 |  |  |
| `lib/router/types.ts` | passed | 3 |  |  |
| `lib/surfaces/registry.ts` | reclassified | 11 | yes | runs the same in QuickJS (11 cases), but its type graph reaches lib/i18n/context.tsx, whose types fail without the DOM library: TS2322: Type '({ children }: { children: ReactNode; }) => Element' is not assignable to type 'FC<{ children: ReactNode; }>'. |
| `lib/theme/daypart.ts` | passed | 3 |  |  |
| `lib/theme/transparency.ts` | passed | 9 |  |  |
| `lib/trackerItemRequests.ts` | reclassified | 5 |  | runs the same in QuickJS (5 cases), but its type graph reaches lib/router/notificationNavigation.ts, whose types fail without the DOM library: TS2304: Cannot find name 'window'. |
| `sync/first-server-connect.ts` | reclassified | 5 |  | runs the same in QuickJS (5 cases), but its type graph reaches sync/persist-cache.ts, whose types fail without the DOM library: TS2304: Cannot find name 'localStorage'. |
| `sync/session-navigation.ts` | passed | 3 |  |  |
| `components/onboarding/desktopRecoveryRouting.ts` | reclassified | 12 |  | runs the same in QuickJS (12 cases), but its type graph reaches lib/desktopHosts.ts, whose types fail without the DOM library: TS2304: Cannot find name 'JsonWebKey'. |
| `components/references/acrossRepositories.ts` | reclassified | 36 | yes | runs the same in QuickJS (36 cases), but its type graph reaches lib/settings/registry.ts, whose types fail without the DOM library: TS7017: Element implicitly has an 'any' type because type 'typeof globalThis' has no index signature. |
| `components/sourceBoard/branchAction.ts` | passed | 5 |  |  |
| `components/sourceBoard/mergeChoice.ts` | reclassified | 22 | yes | runs the same in QuickJS (22 cases), but its type graph reaches components/views/git/mergeMethodPreference.ts, whose types fail without the DOM library: TS2304: Cannot find name 'localStorage'. |
| `components/ui/contextUsageReading.ts` | passed | 2 |  |  |
| `components/views/markdownPreviewFind.ts` | reclassified | 7 |  | runs the same in QuickJS (7 cases), but its types fail without the DOM library: TS2304: Cannot find name 'Range'. |
| `components/views/markdownPreviewHeadings.ts` | reclassified | 6 |  | runs the same in QuickJS (6 cases), but its types fail without the DOM library: TS2812: Property 'querySelectorAll' does not exist on type 'Element'. Try changing the 'lib' compiler option to include 'dom'. |
| `components/views/pendingFileNavigation.ts` | passed | 6 |  |  |
| `components/views/turnSnapshotDiff.ts` | passed | 3 |  |  |
| `lib/integrations-catalog/brand-icons.ts` | passed | 4 |  |  |
| `lib/integrations-catalog/registry.ts` | reclassified | 9 |  | runs the same in QuickJS (9 cases), but its type graph reaches lib/i18n/context.tsx, whose types fail without the DOM library: TS2322: Type '({ children }: { children: ReactNode; }) => Element' is not assignable to type 'FC<{ children: ReactNode; }>'. |
| `lib/multirun/laneStatus.ts` | reclassified | 6 | yes | runs the same in QuickJS (6 cases), but its type graph reaches lib/i18n/context.tsx, whose types fail without the DOM library: TS2322: Type '({ children }: { children: ReactNode; }) => Element' is not assignable to type 'FC<{ children: ReactNode; }>'. |
| `lib/multirun/memberLocation.ts` | reclassified | 5 | yes | runs the same in QuickJS (5 cases), but its type graph reaches lib/runtime-switch.ts, whose types fail without the DOM library: TS2304: Cannot find name 'window'. |
| `lib/planSaveQueue.ts` | passed | 7 |  |  |
| `lib/trackers/containerTree.ts` | passed | 5 |  |  |
| `components/comments/PierreDiffCommentUtils.ts` | reclassified | 16 |  | runs the same in QuickJS (16 cases), but its type graph reaches stores/useInlineCommentDraftStore.ts, whose types fail without the DOM library: TS2304: Cannot find name 'StorageEvent'. |
| `components/comments/wholeFileComment.ts` | reclassified | 3 |  | runs the same in QuickJS (3 cases), but its type graph reaches stores/useInlineCommentDraftStore.ts, whose types fail without the DOM library: TS2304: Cannot find name 'StorageEvent'. |
| `components/icon/sprite.ts` | passed | 4 |  |  |
| `components/layout/contextBreakdown.ts` | passed | 5 |  |  |
| `components/layout/contextPanelPaths.ts` | passed | 1 |  |  |
| `components/layout/guestRailIconMask.ts` | passed | 3 |  |  |
| `components/layout/titlebarControlsWidth.ts` | reclassified | 2 |  | runs the same in QuickJS (2 cases), but its types fail without the DOM library: TS2812: Property 'style' does not exist on type 'HTMLElement'. Try changing the 'lib' compiler option to include 'dom'. |
| `components/model-picker/indexSelectionStore.ts` | passed | 5 |  |  |
| `components/references/referenceBaseChange.ts` | passed | 8 |  |  |
| `components/references/referenceCommentDrafts.ts` | passed | 8 |  |  |
| `components/references/referenceControls.ts` | reclassified | 4 |  | runs the same in QuickJS (4 cases), but its type graph reaches lib/settings/registry.ts, whose types fail without the DOM library: TS7017: Element implicitly has an 'any' type because type 'typeof globalThis' has no index signature. |
| `components/references/referencePickerItems.ts` | reclassified | 13 | yes | runs the same in QuickJS (13 cases), but its type graph reaches lib/settings/registry.ts, whose types fail without the DOM library: TS7017: Element implicitly has an 'any' type because type 'typeof globalThis' has no index signature. |
| `components/references/referenceTimeline.ts` | reclassified | 6 |  | runs the same in QuickJS (6 cases), but its type graph reaches lib/settings/registry.ts, whose types fail without the DOM library: TS7017: Element implicitly has an 'any' type because type 'typeof globalThis' has no index signature. |
| `components/references/resolveComposerReferences.ts` | reclassified | 19 | yes | runs the same in QuickJS (19 cases), but its type graph reaches lib/settings/registry.ts, whose types fail without the DOM library: TS7017: Element implicitly has an 'any' type because type 'typeof globalThis' has no index signature. |
| `components/references/reviewDismissal.ts` | reclassified | 7 |  | runs the same in QuickJS (7 cases), but its type graph reaches lib/settings/registry.ts, whose types fail without the DOM library: TS7017: Element implicitly has an 'any' type because type 'typeof globalThis' has no index signature. |
| `components/references/reviewerEntries.ts` | reclassified | 10 |  | runs the same in QuickJS (10 cases), but its type graph reaches lib/settings/registry.ts, whose types fail without the DOM library: TS7017: Element implicitly has an 'any' type because type 'typeof globalThis' has no index signature. |
| `components/references/trackerCollapsibles.ts` | passed | 5 |  |  |
| `components/references/trackerFilterMemory.ts` | reclassified | 4 |  | runs the same in QuickJS (4 cases), but its type graph reaches lib/settings/registry.ts, whose types fail without the DOM library: TS7017: Element implicitly has an 'any' type because type 'typeof globalThis' has no index signature. |
| `components/ui/dropdown-menu.styles.ts` | passed | 5 |  |  |
| `components/ui/dropdown-navigation.ts` | reclassified | 3 | yes | runs the same in QuickJS (3 cases), but its types fail without the DOM library: TS2344: Type '"altKey" \| "code" \| "ctrlKey" \| "key" \| "metaKey" \| "shiftKey"' does not satisfy the constraint 'keyof KeyboardEvent'. |
| `components/ui/openChamberLogoArt.ts` | passed | 1 |  |  |
| `components/ui/providerLogoFallback.ts` | passed | 2 |  |  |
| `lib/account/backend.ts` | passed | 3 |  |  |
| `lib/agentColors.ts` | passed | 13 |  |  |
| `lib/api/source-control-errors.ts` | passed | 5 |  |  |
| `lib/api/types.ts` | reclassified | 23 |  | runs the same in QuickJS (23 cases), but its type graph reaches lib/settings/registry.ts, whose types fail without the DOM library: TS7017: Element implicitly has an 'any' type because type 'typeof globalThis' has no index signature. |
| `lib/colorPresets.ts` | passed | 4 |  |  |
| `lib/commentAnchor.ts` | passed | 17 |  |  |
| `lib/concurrency.ts` | passed | 7 |  |  |
| `lib/configSync.ts` | passed | 12 |  |  |
| `lib/configUpdate.ts` | passed | 10 |  |  |
| `lib/contextObligatoryMessages.ts` | passed | 9 |  |  |
| `lib/contextWindow/routing.ts` | reclassified | 8 |  | runs the same in QuickJS (8 cases), but its type graph reaches lib/customProviderLogos.ts, whose types fail without the DOM library: TS2304: Cannot find name 'FileReader'. |
| `lib/diff/pullRequestSnapshotCache.ts` | reclassified | 4 |  | runs the same in QuickJS (4 cases), but its type graph reaches lib/runtime-fetch.ts, whose types fail without the DOM library: TS2304: Cannot find name 'window'. |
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
| `lib/fontOptions.ts` | reclassified | 4 |  | runs the same in QuickJS (4 cases), but its type graph reaches lib/i18n/context.tsx, whose types fail without the DOM library: TS2322: Type '({ children }: { children: ReactNode; }) => Element' is not assignable to type 'FC<{ children: ReactNode; }>'. |
| `lib/guests/update-notice.ts` | passed | 1 |  |  |
| `lib/i18n/format.ts` | passed | 14 (+1 excluded) |  |  |
| `lib/ime.ts` | reclassified | 5 |  | runs the same in QuickJS (5 cases), but its types fail without the DOM library: TS2339: Property 'isComposing' does not exist on type 'KeyboardEvent'. |
| `lib/invisibleText.ts` | passed | 2 |  |  |
| `lib/locations/localProjectRoots.ts` | passed | 1 | yes |  |
| `lib/messages/executionMeta.ts` | passed | 6 |  |  |
| `lib/messages/inlineMessageLinks.ts` | passed | 3 |  |  |
| `lib/messages/messageText.ts` | passed | 20 |  |  |
| `lib/messages/providerAuthError.ts` | passed | 8 |  |  |
| `lib/messages/referenceLinkChip.ts` | reclassified | 13 | yes | runs the same in QuickJS (13 cases), but its type graph reaches lib/i18n/context.tsx, whose types fail without the DOM library: TS2322: Type '({ children }: { children: ReactNode; }) => Element' is not assignable to type 'FC<{ children: ReactNode; }>'. |
| `lib/messages/sessionMentionChip.ts` | passed | 8 |  |  |
| `lib/metadataParse.ts` | passed | 9 |  |  |
| `lib/miniChatWindow.ts` | passed | 1 |  |  |
| `lib/modelDisplay.ts` | passed | 7 |  |  |
| `lib/modelVariants.ts` | passed | 5 |  |  |
| `lib/motion/rowDisclosure.ts` | reclassified | 4 |  | runs the same in QuickJS (4 cases), but its types fail without the DOM library: TS2304: Cannot find name 'Keyframe'. |
| `lib/multirun/title.ts` | passed | 4 |  |  |
| `lib/nestedRepositories.ts` | passed | 11 | yes |  |
| `lib/opencode/directory-headers.ts` | passed | 12 |  |  |
| `lib/opencode/json.ts` | reclassified | 8 (+1 excluded) |  | runs the same in QuickJS (8 cases), but its type graph reaches stores/useInlineCommentDraftStore.ts, whose types fail without the DOM library: TS2304: Cannot find name 'StorageEvent'. |
| `lib/opencode/message-ownership.ts` | passed | 13 |  |  |
| `lib/opencode/model.ts` | passed | 30 |  |  |
| `lib/opencode/opencode-namespace-tools.ts` | passed | 9 |  |  |
| `lib/opencode/provider-catalog.ts` | passed | 7 |  |  |
| `lib/opencode/skill-mentions.ts` | passed | 9 |  |  |
| `lib/opencode/tool-name.ts` | passed | 6 |  |  |
| `lib/opencode/toolRowPreview.ts` | passed | 15 |  |  |
| `lib/path-utils.ts` | passed | 16 |  |  |
| `lib/projectActions.ts` | reclassified | 3 |  | runs the same in QuickJS (3 cases), but its type graph reaches lib/desktopSsh.ts, whose types fail without the DOM library: TS2304: Cannot find name 'window'. |
| `lib/projectRepositories.ts` | reclassified | 22 | yes | runs the same in QuickJS (22 cases), but its type graph reaches lib/settings/registry.ts, whose types fail without the DOM library: TS7017: Element implicitly has an 'any' type because type 'typeof globalThis' has no index signature. |
| `lib/quota/providers/index.ts` | passed | 3 |  |  |
| `lib/quota/windowKeys.ts` | passed | 8 |  |  |
| `lib/relay/transport-error.ts` | passed | 9 |  |  |
| `lib/routing/autoModel.ts` | passed | 4 |  |  |
| `lib/routing/contextWindowLimits.ts` | passed | 11 | yes |  |
| `lib/settings/pageTitle.ts` | reclassified | 2 |  | runs the same in QuickJS (2 cases), but its type graph reaches lib/runtime-switch.ts, whose types fail without the DOM library: TS2304: Cannot find name 'window'. |
| `lib/settings/settingValue.ts` | reclassified | 6 |  | runs the same in QuickJS (6 cases), but its type graph reaches lib/desktop.ts, whose types fail without the DOM library: TS2304: Cannot find name 'window'. |
| `lib/shiki/pierreDiffTint.ts` | passed | 1 |  |  |
| `lib/shiki/textMateThemeFromAppTheme.ts` | passed | 6 |  |  |
| `lib/snippetNames.ts` | passed | 4 |  |  |
| `lib/spaces/space-creation-requests.ts` | reclassified | 6 |  | runs the same in QuickJS (6 cases), but its type graph reaches lib/runtime-fetch.ts, whose types fail without the DOM library: TS2304: Cannot find name 'window'. |
| `lib/surfaces/modes.ts` | passed | 7 |  |  |
| `lib/theme/readableColors.ts` | passed | 4 |  |  |
| `lib/timezones.ts` | passed | 3 |  |  |
| `lib/trackers/extension.ts` | passed | 8 |  |  |
| `lib/trackers/itemContext.ts` | passed | 2 |  |  |
| `lib/trackers/legacyLinear.ts` | passed | 11 |  |  |
| `lib/trackers/presentation.ts` | reclassified | 10 |  | runs the same in QuickJS (10 cases), but its type graph reaches lib/i18n/context.tsx, whose types fail without the DOM library: TS2322: Type '({ children }: { children: ReactNode; }) => Element' is not assignable to type 'FC<{ children: ReactNode; }>'. |
| `lib/trackers/projectMapping.ts` | passed | 8 |  |  |
| `lib/trackers/stateLook.ts` | reclassified | 10 |  | runs the same in QuickJS (10 cases), but its type graph reaches lib/settings/registry.ts, whose types fail without the DOM library: TS7017: Element implicitly has an 'any' type because type 'typeof globalThis' has no index signature. |
| `lib/typography.ts` | passed | 20 |  |  |
| `lib/voice/summarize.ts` | passed | 6 |  |  |
| `lib/walkthrough/types.ts` | passed | 7 |  |  |
| `lib/workflows/availability.ts` | passed | 3 |  |  |
| `lib/workspace/zoneDropTargets.ts` | passed | 7 |  |  |
| `lib/workspace/zoneFit.ts` | passed | 5 |  |  |
| `lib/worktrees/worktreePaths.ts` | reclassified | 9 | yes | runs the same in QuickJS (9 cases), but its type graph reaches lib/settings/registry.ts, whose types fail without the DOM library: TS7017: Element implicitly has an 'any' type because type 'typeof globalThis' has no index signature. |
| `lib/worktrees/worktreeRemovalFlow.ts` | reclassified | 21 | yes | runs the same in QuickJS (21 cases), but its type graph reaches lib/settings/registry.ts, whose types fail without the DOM library: TS7017: Element implicitly has an 'any' type because type 'typeof globalThis' has no index signature. |
| `lib/worktrees/worktreeSourceBranchPreference.ts` | passed | 6 |  |  |
| `share-document/shims/desktop.ts` | passed | 2 |  |  |
| `share-document/shims/effective-directory.ts` | passed | 1 |  |  |
| `share-document/shims/emoji-picker.ts` | passed | 2 |  |  |
| `share-document/shims/extension-block-frame.tsx` | reclassified | 0 |  | no test: needs cases from the source |
| `stores/config/directorySnapshots.ts` | reclassified | 10 |  | runs the same in QuickJS (10 cases), but its type graph reaches lib/voiceKeysApi.ts, whose types fail without the DOM library: TS2304: Cannot find name 'window'. |
| `stores/gitDiffReads.ts` | passed | 7 |  |  |
| `stores/gitStatusMerge.ts` | reclassified | 13 |  | runs the same in QuickJS (13 cases), but its type graph reaches lib/settings/registry.ts, whose types fail without the DOM library: TS7017: Element implicitly has an 'any' type because type 'typeof globalThis' has no index signature. |
| `stores/globalSessionStructure.ts` | passed | 2 | yes |  |
| `stores/nestedRepoDiscovery.ts` | reclassified | 4 |  | runs the same in QuickJS (4 cases), but its type graph reaches lib/runtime-fetch.ts, whose types fail without the DOM library: TS2304: Cannot find name 'window'. |
| `stores/sessionListProjection.ts` | passed | 7 |  |  |
| `stores/skillVisibility.ts` | passed | 11 |  |  |
| `stores/ui/agentActions.ts` | reclassified | 10 |  | runs the same in QuickJS (10 cases), but its type graph reaches lib/customProviderLogos.ts, whose types fail without the DOM library: TS2304: Cannot find name 'FileReader'. |
| `stores/ui/modelActions.ts` | reclassified | 27 |  | runs the same in QuickJS (27 cases), but its type graph reaches lib/customProviderLogos.ts, whose types fail without the DOM library: TS2304: Cannot find name 'FileReader'. |
| `stores/ui/notificationActions.ts` | reclassified | 5 |  | runs the same in QuickJS (5 cases), but its type graph reaches lib/customProviderLogos.ts, whose types fail without the DOM library: TS2304: Cannot find name 'FileReader'. |
| `stores/utils/notificationTemplates.ts` | passed | 10 |  |  |
| `stores/utils/tokenUtils.ts` | passed | 31 |  |  |
| `sync/child-session-discovery.ts` | passed | 2 |  |  |
| `sync/connection-lost-error.ts` | passed | 7 |  |  |
| `sync/directory-recovery-snapshots.ts` | reclassified | 16 |  | runs the same in QuickJS (16 cases), but its type graph reaches lib/opencode/client.ts, whose types fail without the DOM library: TS2339: Property 'env' does not exist on type 'ImportMeta'. |
| `sync/event-coalescing.ts` | reclassified | 22 |  | runs the same in QuickJS (22 cases), but its type graph reaches lib/opencode/history-image.ts, whose types fail without the DOM library: TS2304: Cannot find name 'FileReader'. |
| `sync/forked-session.ts` | passed | 5 |  |  |
| `sync/interrupted-turn-recovery.ts` | reclassified | 25 |  | runs the same in QuickJS (25 cases), but its type graph reaches sync/persist-cache.ts, whose types fail without the DOM library: TS2304: Cannot find name 'localStorage'. |
| `sync/location-scoped-forms.ts` | passed | 1 |  |  |
| `sync/optimistic.ts` | passed | 7 |  |  |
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
| `sync/session-opening-inbox.ts` | reclassified | 10 |  | runs the same in QuickJS (10 cases), but its type graph reaches lib/opencode/client.ts, whose types fail without the DOM library: TS2339: Property 'env' does not exist on type 'ImportMeta'. |
| `sync/session-restore-rule.ts` | passed | 8 |  |  |
| `sync/session-worktree-contract.ts` | reclassified | 39 | yes | runs the same in QuickJS (39 cases), but its type graph reaches lib/settings/registry.ts, whose types fail without the DOM library: TS7017: Element implicitly has an 'any' type because type 'typeof globalThis' has no index signature. |
| `sync/sync-empty-values.ts` | passed | 2 |  |  |
| `sync/types.ts` | reclassified | 15 |  | runs the same in QuickJS (15 cases), but its type graph reaches lib/opencode/client.ts, whose types fail without the DOM library: TS2339: Property 'env' does not exist on type 'ImportMeta'. |
| `sync/user-message-history.ts` | reclassified | 8 |  | runs the same in QuickJS (8 cases), but its type graph reaches lib/opencode/client.ts, whose types fail without the DOM library: TS2339: Property 'env' does not exist on type 'ImportMeta'. |
| `lib/i18n/textDirection.ts` | passed | 43 |  |  |
| `lib/fileSize.ts` | passed | 3 |  |  |
| `lib/jsonTreeUtils.ts` | passed | 5 |  |  |
