# work-status-context-section: registration

### packages/nsh/harness/Harness.tsx

```tsx
import { WorkStatusContextSectionFixture } from "./fixtures/work-status-context-section";
```

```tsx
  ["work-status-context-section", WorkStatusContextSectionFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { WorkStatusContextSectionFixture } from "./work-status-context-section";
```

```ts
  ["work-status-context-section", WorkStatusContextSectionFixture],
```

### packages/nsh/ui-units.json

```json
    "components/chat/work-status/WorkStatusContextSection.tsx": {
      "module": "src/ui/work-status-context-section.tsx",
      "exports": {
        "WorkStatusContextSection": "WorkStatusContextSection"
      }
    },
```

### packages/nsh/src/ui/icons/names.json

```json
  "book",
  "linear",
  "link",
  "pushpin-2-fill",
  "record-circle",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_book from "./book.svg";
import icon_linear from "./linear.svg";
import icon_link from "./link.svg";
import icon_pushpin_2_fill from "./pushpin-2-fill.svg";
import icon_record_circle from "./record-circle.svg";
```

```ts
  "book": icon_book,
  "linear": icon_linear,
  "link": icon_link,
  "pushpin-2-fill": icon_pushpin_2_fill,
  "record-circle": icon_record_circle,
```

The five SVG files under `src/ui/icons/` (written by `node tools/icons.mjs`) are committed. Tracker icons other than Linear (`trackerPresentation`) are not registered; an unknown name draws no glyph.

### packages/nsh/DOCUMENTATION.md (Units table row)

```md
| work-status-context-section | `components/chat/work-status/WorkStatusContextSection.tsx` | `src/ui/work-status-context-section.tsx` | The section is drawn from lifted values (below): the session's links, plans, pinned knowledge, loaded skills and counts come from stores, sync and network calls that NSH does not import. The summary, identifiers, aria labels and row order are computed here with packages/ui's admitted `linkedIssues`, `terminology`, `changeRequestCopy` and `trackers/presentation`. `oc-ref-tint` and `refTintStyle` are a `color` / `tintColor` style from the look's color. `dir="auto"` on titles is dropped (NSH texts take their paragraph's direction). The copy-link button's `group-hover/linked` / `group-focus-within/linked` reveal is written as in React; `pointer-coarse:` is a phone or tablet idiom (`platform.idiom`). A failed unlink (`onUnlink` rejects) shows React's error toast. |
```

## Lifted props

| Prop | Stands for (packages/ui module) | Absent |
|---|---|---|
| `isDraft` | `useSessionUIStore` `newSessionDraft.open` with `sessionId === null` (`sync/session-ui-store.ts`) | `false` |
| `linked` | `getDistinctLinkedIssues(useSession(...), useRepositoryUrlMatcher())` (`sync/sync-context.tsx`, `lib/source-control/repositoryUrlMatcher.ts`) | none |
| `urlMatcher` | `useRepositoryUrlMatcher()` (`lib/source-control/repositoryUrlMatcher.ts`) | a matcher that matches no URL, so a repository link reads `#<number>` and opens as a guest link |
| `linkedLooks` | `liveLookById` built from `useTrackedPullVisualSummaries`, `useTrackedIssueStates`, `useTrackedWorkItemStates` (`stores/useTrackedItemsStore.ts`), `useFreshestSourceControlVisualSummaryForBranch` (`stores/useGitHubPrStatusStore.ts`), `useGitStore`; keyed as React keys it (`RepositoryThreadRef.key`, or a tracker id lower-cased) | no live look: muted icon, plain reference |
| `linkedRepository` | `useOutsideRepository(url, directory)` (`components/sourceBoard/useOutsideRepository.ts`) | no repository name |
| `trackerNames` | `useTrackerDescriptors()` names (`lib/trackers/registry.ts`) | the provider id |
| `linkedPlans` | `useSessionLinkedPlans` (`stores/useProjectContextStore.ts`, `hooks/useProjectContextOwner.ts`, `lib/projectContextSync.ts`) | none |
| `knowledge` | `fetchSessionKnowledgeSummary` and the draft's `resolveDraftPinnedKnowledge` (`lib/sessionKnowledgeApi.ts`, `stores/useProjectContextStore.ts`, `stores/useAgentMemoryStore.ts`) | empty |
| `loadedSkills` | `useSessionMessagesSelector(..., selectSessionLoadedSkills)` (`sync/sync-context.tsx`) | none |
| `skillCount` | `selectAvailableSkillsForDirectory` (`stores/useSkillsStore.ts`) | 0 |
| `mcpCount` | connected servers of `useMcpStore.getStatusForDirectory` (`stores/useMcpStore.ts`) | 0 |
| `canOpenPlans` | `projectRef && directory` (`hooks/useProjectContextOwner.ts`) | `false` |
| `onOpenPlan` | `openLinkedPlan` + `leaveWorkStatus` (`stores/useUIStore.ts`, `apps/mobileAppContext.tsx`, `leaveWorkStatus.ts`) | nothing |
| `onUnpinNote`, `onUnpinPlan` | `setSessionProjectContextPin` / `setDraftProjectContextPin` (`lib/sessionKnowledgeApi.ts`, `sync/session-ui-store.ts`) | nothing |
| `onUnlink` | `sessionActions.setLinkedIssue(sessionId, directory, entry, false)` (`sync/session-actions.ts`) | nothing |
| `onOpenLinked` | `useOpenTrackerItem` + `leaveWorkStatus` (`components/sourceBoard/openTrackerItem.ts`) | nothing |
| `onCopyLink` | `useCopyReferenceLink` (`components/references/useCopyReferenceLink.ts`) | nothing |
| `onOpenSkill` | `openLoadedSkill` (`openSkillSettings`, `RuntimeAPIContext` editor, `useUIStore.openContextFile`, mobile actions) | nothing |
| `onPresenceChange` | `useReportWorkStatusPresence('context-sources', …)` (`presenceContext.ts`) | nothing reported |

## Needs from other units

- `work-status-primitives` (not written yet): this unit uses `WorkStatusCollapsibleSection`, `WorkStatusRow` and `WorkStatusValue` with React's props, plus `testID` on each, `class` for React's `className` on `WorkStatusRow`, and `onClick` as a no-argument press handler.

## Fixture notes

- The React fixture runs the real component under `SyncProvider` with an SDK that never answers, publishes one session per state into the directory's child store (links in `metadata.openchamber.linked_issues`, loaded skills as a user message's `skills`), answers `/api/session-knowledge/summary` with each state's knowledge and `/api/config/skills` with none, and expands the section in `useUIStore`; the NSH fixture expands it in the same store. Skill and MCP counts are 0 in every state, since both stores are global to the page.
- React's aria label of a GitHub link names the provider (its matcher knows GitHub); the NSH fixture passes no matcher, so its label is the guest form. Texts on screen are the same (`#12`).
