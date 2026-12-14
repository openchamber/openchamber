# context-surface-panes registration

## packages/nsh/harness/Harness.tsx

```
import { ContextSurfacePanesFixture } from "./fixtures/context-surface-panes";
  ["context-surface-panes", ContextSurfacePanesFixture],
  ["context-surface-panes-empty", ContextSurfacePanesFixture],
  ["context-surface-panes-tree", ContextSurfacePanesFixture],
  ["context-surface-panes-editor", ContextSurfacePanesFixture],
  ["context-surface-panes-editor-hidden", ContextSurfacePanesFixture],
  ["context-surface-panes-preparing", ContextSurfacePanesFixture],
  ["context-surface-panes-draft-ready", ContextSurfacePanesFixture],
  ["context-surface-panes-folder-gone", ContextSurfacePanesFixture],
  ["context-surface-panes-terminal", ContextSurfacePanesFixture],
  ["context-surface-panes-terminal-local-gone", ContextSurfacePanesFixture],
  ["context-surface-panes-terminal-target-gone", ContextSurfacePanesFixture],
  ["context-surface-panes-terminal-closed", ContextSurfacePanesFixture],
  ["context-surface-panes-git", ContextSurfacePanesFixture],
  ["context-surface-panes-git-gone", ContextSurfacePanesFixture],
  ["context-surface-panes-diff-target", ContextSurfacePanesFixture],
  ["context-surface-panes-diff-gone", ContextSurfacePanesFixture],
  ["context-surface-panes-diff-preparing", ContextSurfacePanesFixture],
  ["context-surface-panes-chat", ContextSurfacePanesFixture],
  ["context-surface-panes-chat-invalid", ContextSurfacePanesFixture],
  ["context-surface-panes-chat-covered", ContextSurfacePanesFixture],
  ["context-surface-panes-browser", ContextSurfacePanesFixture],
  ["context-surface-panes-browser-gone", ContextSurfacePanesFixture],
  ["context-surface-panes-browser-preparing", ContextSurfacePanesFixture],
  ["context-surface-panes-walkthrough", ContextSurfacePanesFixture],
  ["context-surface-panes-walkthrough-gone", ContextSurfacePanesFixture],
  ["context-surface-panes-walkthrough-target", ContextSurfacePanesFixture],
  ["context-surface-panes-page", ContextSurfacePanesFixture],
  ["context-surface-panes-page-unseen", ContextSurfacePanesFixture],
  ["context-surface-panes-plugin", ContextSurfacePanesFixture],
  ["context-surface-panes-plugin-simple", ContextSurfacePanesFixture],
  ["context-surface-panes-plugin-surface", ContextSurfacePanesFixture],
  ["context-surface-panes-narrow", ContextSurfacePanesFixture],
  ["context-surface-panes-rtl", ContextSurfacePanesFixture],
  ["context-surface-panes-uk", ContextSurfacePanesFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { ContextSurfacePanesFixture } from "./context-surface-panes";
  ["context-surface-panes", ContextSurfacePanesFixture],
  ["context-surface-panes-empty", ContextSurfacePanesFixture],
  ["context-surface-panes-tree", ContextSurfacePanesFixture],
  ["context-surface-panes-editor", ContextSurfacePanesFixture],
  ["context-surface-panes-editor-hidden", ContextSurfacePanesFixture],
  ["context-surface-panes-preparing", ContextSurfacePanesFixture],
  ["context-surface-panes-draft-ready", ContextSurfacePanesFixture],
  ["context-surface-panes-folder-gone", ContextSurfacePanesFixture],
  ["context-surface-panes-terminal", ContextSurfacePanesFixture],
  ["context-surface-panes-terminal-local-gone", ContextSurfacePanesFixture],
  ["context-surface-panes-terminal-target-gone", ContextSurfacePanesFixture],
  ["context-surface-panes-terminal-closed", ContextSurfacePanesFixture],
  ["context-surface-panes-git", ContextSurfacePanesFixture],
  ["context-surface-panes-git-gone", ContextSurfacePanesFixture],
  ["context-surface-panes-diff-target", ContextSurfacePanesFixture],
  ["context-surface-panes-diff-gone", ContextSurfacePanesFixture],
  ["context-surface-panes-diff-preparing", ContextSurfacePanesFixture],
  ["context-surface-panes-chat", ContextSurfacePanesFixture],
  ["context-surface-panes-chat-invalid", ContextSurfacePanesFixture],
  ["context-surface-panes-chat-covered", ContextSurfacePanesFixture],
  ["context-surface-panes-browser", ContextSurfacePanesFixture],
  ["context-surface-panes-browser-gone", ContextSurfacePanesFixture],
  ["context-surface-panes-browser-preparing", ContextSurfacePanesFixture],
  ["context-surface-panes-walkthrough", ContextSurfacePanesFixture],
  ["context-surface-panes-walkthrough-gone", ContextSurfacePanesFixture],
  ["context-surface-panes-walkthrough-target", ContextSurfacePanesFixture],
  ["context-surface-panes-page", ContextSurfacePanesFixture],
  ["context-surface-panes-page-unseen", ContextSurfacePanesFixture],
  ["context-surface-panes-plugin", ContextSurfacePanesFixture],
  ["context-surface-panes-plugin-simple", ContextSurfacePanesFixture],
  ["context-surface-panes-plugin-surface", ContextSurfacePanesFixture],
  ["context-surface-panes-narrow", ContextSurfacePanesFixture],
  ["context-surface-panes-rtl", ContextSurfacePanesFixture],
  ["context-surface-panes-uk", ContextSurfacePanesFixture],
```

## packages/nsh/ui-units.json

```
    "components/chat/ErrorResponseDetails.tsx": {
      "module": "src/ui/error-response-details.tsx",
      "exports": {
        "ErrorResponseDetails": "ErrorResponseDetails"
      }
    },
    "components/chat/LongErrorText.tsx": {
      "module": "src/ui/long-error-text.tsx",
      "exports": {
        "LongErrorText": "LongErrorText"
      }
    },
    "components/chat/message/parts/PlainDiffFallback.tsx": {
      "module": "src/ui/plain-diff-fallback.tsx",
      "exports": {
        "PlainDiffFallback": "PlainDiffFallback"
      }
    },
    "components/chat/message/parts/toolRow/ToolScrollableSection.tsx": {
      "module": "src/ui/tool-scrollable-section.tsx",
      "exports": {
        "ToolScrollableSection": "ToolScrollableSection"
      }
    },
    "components/layout/ContextSurfacePanes.tsx": {
      "module": "src/ui/context-surface-panes.tsx",
      "exports": {
        "ContextSurfacePanes": "ContextSurfacePanes"
      }
    },
    "components/views/git/ChangedPathLabel.tsx": {
      "module": "src/ui/changed-path-label.tsx",
      "exports": {
        "ChangedPathLabel": "ChangedPathLabel"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```
  "file-code",
```

## packages/nsh/src/ui/icons/index.ts

```
import icon_file_code from "./file-code.svg";
  "file-code": icon_file_code,
```

## packages/nsh/DOCUMENTATION.md

```md
| ContextSurfacePanes | `components/layout/ContextSurfacePanes.tsx` | `src/ui/context-surface-panes.tsx` renders and routes the context panes from store tabs and zone placement, keeping the terminal independent of tab selection and seen extension panes mounted while hidden | Runtime tasks are host bindings: browser lifetime, file/plan request routing, settlement and chat exposure, and surface-specific controllers. |
```

## Lifted props

- `effectiveDirectory`, `panelState`, `draftSpace`, `folderGone`, and `chatCovered` supply `useEffectiveDirectory`, `useGuestTabsInScope`, `useDraftRemoteTarget`, `useWatchedFolderGone`, and the right slot's chat coverage. Without `panelState` the component reads the unfiltered stored tabs; without a directory it opens nothing.
- `zonePresentation` supplies `useClosingZoneTab`, `useOpenUntilSettled`, `useOpenWhenSettled`, and `isZoneExposed`. Without it the panes follow the stored zone without a settlement delay. `displacedZones` is the current displacement state from `zoneFitWatch`; `headerSlots` supplies the native header slots.
- `loadedBrowserTabs` is the retained live-tab set, including loaded user/agent tabs, tabs pinned by dictation, and the active browser. Without it only the exposed browser mounts. The host owns browser tab activity, idle eviction, sleeping-tab wake, agent opener/closer registration, and dictation. `onShownBrowserTab` publishes the selected ID scoped to its directory.
- `guestSurfaces` supplies whether each guest has a shared surface and its resolved docking. A guest without a supplied record is a regular guest page. The host supplies the filtered tab catalog and scope.
- `onViewChat` acquires and releases external chat exposure; the host owns checking active window focus and publishing the viewed state. `selectEditorFile` supplies the file tabs store action, with `sameEditorUpstream` supplying the location check. Outside-root selection is never enabled in a draft space.
- `files`, `tree`, `terminal`, `browser`, `chat`, `sideChat`, `git`, `diff`, `walkthrough`, and `receivedPage` forward optional native child bindings. The pane retains authoritative scope, phase, visibility, and close/scope-change callbacks.

## Needs from other units

- `zone-pane` moves a persistent pane between zone hosts and owns the docked scope, pause context, closing semantics, and accessibility exclusion for inert panes. Its `className` and `testID` apply to the same pane node.
- `context-panel-header-slot` provides the active zone's toolbar destination. A Terminal drag-out gesture needs the native zone host/terminal controller to supply the equivalent of `ZoneSurfaceDragContext`.
- `terminal-view`, `browser-pane`, `chat-view`, `side-chat-session-line`, `folder-gone-pane`, `received-page-panel`, `editor-tree-column`, `sidebar-files-tree`, `files-view`, `git-view`, `diff-view`, `walkthrough-view`, and `guest-panel-content` provide content. Writer-check permits missing imports on the base; verify their composition after integration.
- The runtime host must subscribe to `file-open-request` and `plan-open-request` and route them into the admitted UI actions. The pane does not own those subscriptions or native guest sandboxing.

## React test mapping

- `contextPanelTerminalTarget.test.ts` covers keeping the terminal across a non-terminal active tab and using the stored target directory. The native test switches between terminal and Git, asserts the terminal prompt and scoped target, and distinguishes a targeted terminal from one in a missing panel directory.
- `issue-6087-hiddenGuestPane.test.tsx` covers staying laid out with opacity zero while inactive and revealing the same web frame without input while hidden. The native test holds the docked pane box across both switches and asserts opacity changes; the real extension frame lifetime depends on the native guest child and the ZonePane inert contract.
- The pane owns no direct user controls. The fixture's tab switches drive the real shared UI store; individual child controls are tested with their own units.
