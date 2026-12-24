# session-tabs-strip registration

## packages/nsh/harness/Harness.tsx

```tsx
import { SessionTabsStripFixture } from "./fixtures/session-tabs-strip";
```

```tsx
  ["session-tabs-strip", SessionTabsStripFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SessionTabsStripFixture } from "./session-tabs-strip";
```

```ts
  ["session-tabs-strip", SessionTabsStripFixture],
```

## packages/nsh/ui-units.json

```json
    "components/layout/SessionTabsStrip.tsx": {
      "module": "src/ui/session-tabs-strip.tsx",
      "exports": {
        "SessionTabsStrip": "SessionTabsStrip"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "edit",
```

```json
  "shield",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_edit from "./edit.svg";
```

```ts
import icon_shield from "./shield.svg";
```

```ts
  "edit": icon_edit,
```

```ts
  "shield": icon_shield,
```

The SVG files `src/ui/icons/edit.svg` and `src/ui/icons/shield.svg` (written by `node tools/icons.mjs`) are committed.

## packages/nsh/DOCUMENTATION.md (Units table row)

```md
| SessionTabsStrip | `packages/ui/src/components/layout/SessionTabsStrip.tsx` | `src/ui/session-tabs-strip.tsx` | Drag to reorder is a `PanResponder` per tab (8 pt with a mouse, a 200 ms hold on touch) that drops on the nearest tab centre, where React uses dnd-kit. The tab strip scrolls in an NSH horizontal `Scroll` with the edge fades as a `maskImage`; vertical wheel to horizontal scroll (`scrollTabsWithWheel`) is not ported, and neither are the window drag regions of the desktop titlebar (`app-region-no-drag`, `data-gap-in-view`, `data-tabs-overflow`). The separators between inactive tabs (`.session-tab-slot::before`) and the title fade (`.session-tab-title`) are views and a `maskImage`. A double click is an `onPress` with `clickCount` 2, the middle click an `onMouseUp` with `button` `"middle"`. NSH `ContextMenu` has no `onOpenChangeComplete` or `finalFocus`: `onMenuOpenChangeComplete` runs when the menu opens or closes, `menuReturnsFocus` is not read. The close button shows on hover and while it holds the keyboard focus (`onFocus`/`onBlur`), as React's `focus-visible:opacity-100` and `group-has-[:focus-visible]` do. |
```

## Lifted props

| Prop | Stands for | Absent |
|---|---|---|
| `sessionTurnActivity` | `useSessionTurnActivity` (`sync/global-session-status.ts`, not admitted) | `null`: no session is running |
| `pendingRequest` | `useGlobalBlockingRequestsStore` selector (`sync/global-blocking-requests.ts`, not admitted) | `null` |
| `isSessionUnread`, `isSessionMarkedUnread` | `useSessionUnread`, `useSessionMarkedUnread` (`sync/session-unread.ts`, not admitted) | `false` |
| `isAiRenamePending` | `useIsSessionAiRenamePending` (`sync/use-session-ai-rename.ts`, not admitted) | `false` |
| `sessionProjectMark` | `SessionProjectIcon`'s project, chat and machine resolution from `directory` and `projectID` (`useProjectsStore`, `useSessionUIStore`, `useDirectoryStore`, `useSpaceProjectDirectory`, `useMachineHubProject` and the project image; the NSH `SessionProjectIcon` takes the resolved `mark`) | `{ kind: "none" }`: no mark, as React draws with no known project, home or machine |
| `multiRunMemberIds` | `useMultiRunMemberIds` (`lib/multirun/useMultiRuns.ts`, not admitted) | `[]` |
| `tabScope` | `sessionTabChatsScope`, `sessionTabScopeFor`, `sessionTabSeedFor` (`lib/sessionTabScope.ts`, not admitted) | per-workspace tabs enter no scope (as React does when the scope is `null`) |
| `closeSessionTab`, `activateSessionTabByIndex` | `closeSessionTabAndActivateNeighbour`, `activateSessionTabByIndex` (`lib/sessionTabs.ts`, not admitted) | nothing happens |
| `registerCloseTabTarget` | `registerCloseTabTarget` (`lib/closeTabTarget.ts`, not admitted) | nothing is registered |
| `toggleSessionRead` | `toggleSessionRead` (`components/session/sessionReadActions.ts`, not admitted) | Alt-press does nothing |
| `openSessionInSidePanel` | `openSessionInSidePanel` (`components/session/sessionSidePanel.ts`, not admitted) | Shift-press does nothing |
| `vscodeRuntime` | `isVSCodeRuntime()` (`lib/desktop.ts`, not admitted) | `false` |
| `draftText` | `useSessionDraftsStore` drafts (`stores/useSessionDraftsStore.ts`, not admitted) | `""`: the draft tab says the draft title |
| `currentDirectory` | `useDirectoryStore.getState().currentDirectory` (`stores/useDirectoryStore.ts`, not admitted) | `null` |
| `tabShortcut`, `closeTabShortcut`, `newChatShortcut` | the formatted shortcuts from `lib/shortcuts` (`getEffectiveShortcutPrefix`, `getEffectiveShortcutCombo`, `formatShortcutForDisplay`, not admitted; `isDesktopShell` picks `mod+w` for closing) | no shortcut in the tooltips |

## Active tab fill

React's theme provider adds a rule for its built-in themes (`lib/theme/themeLook.ts`): the active tab, the draft tab and the pending tab take 7% of the text colour in a light theme and 13% in a dark one, in place of `interactive.selection`. An imported theme keeps its own selection colour. The strip reads the current theme from `ThemeSystemContext` to do the same. Neither fixture has a theme provider, so both draw `interactive.selection` there.

## Fixture

The stores are global, so every frame shows the same eight tabs: the current one (its title is the strip's `children`, and it is marked unread, so it shows the unread dot React shows for a marked current tab), an unread one, a running lead, one waiting on a permission (a Hebrew title), a failed one, one waiting on a question, one whose title is being generated, and an untitled preview tab. The React fixture sets the session status and blocking requests stores, starts a never-ending title generation for the renaming tab (`runSessionTitleGeneration`) and provides the sync runtime context `useIsSessionAiRenamePending` reads; its menu item runs `closeOtherTabs` as the NSH fixture's does. The NSH fixture gives the same through the lifted props: unread and marked-unread computed from the sessions with `sync/session-unread`'s rule, and `closeSessionTab` / `activateSessionTabByIndex` doing what `lib/sessionTabs` does for global tabs, so closing a tab changes both sides alike.

States that only the global stores could set and that no control of the strip reaches are not in the fixtures: the pending tab (the current session not among the tabs), an empty strip, and a draft tab with typed text (`useSessionDraftsStore`). The draft tab with its default title is reached by pressing New session.

The behavior test has no way to focus a view, double-click or middle-click (the `nsh/test` app has no such calls), so keyboard selection (Enter, Space), focus on the close button and on New session are proven by `interactions.json` only; the double click that pins the preview tab and the middle click that closes are not proven. States differ by width (all tabs fit, overflow with fades), direction and `suppressActiveTabControls`.

## Needs from other units

- `session-menu-slots`: `contextSessionMenuSlots` and the `SessionMenuSlots` type.
- `session-activity-indicator`: `SessionActivityIndicator` with `state` and `class`.
- `lead-avatar-icon`: `LeadAvatarIcon` with `sessionId`, `avatar`, `class` and React's `role`, `aria-hidden`, `aria-label`.
- `session-project-icon`: `SessionProjectIcon` with `directory` and `projectID`; the unit hides it on hover with a wrapping view's opacity instead of its `className`.
- `context-menu`: `onOpenChangeComplete` and a `finalFocus` for the menu.
