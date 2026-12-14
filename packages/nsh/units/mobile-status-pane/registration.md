# mobile-status-pane registration

## packages/nsh/harness/Harness.tsx

```
import { MobileStatusPaneFixture } from "./fixtures/mobile-status-pane";
  ["mobile-status-pane", MobileStatusPaneFixture],
  ["mobile-status-pane-empty", MobileStatusPaneFixture],
  ["mobile-status-pane-hidden", MobileStatusPaneFixture],
  ["mobile-status-pane-all-hidden", MobileStatusPaneFixture],
  ["mobile-status-pane-invisible-all-hidden", MobileStatusPaneFixture],
  ["mobile-status-pane-dialog", MobileStatusPaneFixture],
  ["mobile-status-pane-narrow", MobileStatusPaneFixture],
  ["mobile-status-pane-rtl", MobileStatusPaneFixture],
  ["mobile-status-pane-uk", MobileStatusPaneFixture],
  ["mobile-status-pane-lifecycle", MobileStatusPaneFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { MobileStatusPaneFixture } from "./mobile-status-pane";
  ["mobile-status-pane", MobileStatusPaneFixture],
  ["mobile-status-pane-empty", MobileStatusPaneFixture],
  ["mobile-status-pane-hidden", MobileStatusPaneFixture],
  ["mobile-status-pane-all-hidden", MobileStatusPaneFixture],
  ["mobile-status-pane-invisible-all-hidden", MobileStatusPaneFixture],
  ["mobile-status-pane-dialog", MobileStatusPaneFixture],
  ["mobile-status-pane-narrow", MobileStatusPaneFixture],
  ["mobile-status-pane-rtl", MobileStatusPaneFixture],
  ["mobile-status-pane-uk", MobileStatusPaneFixture],
  ["mobile-status-pane-lifecycle", MobileStatusPaneFixture],
```

## packages/nsh/ui-units.json

```
    "apps/MobileStatusPane.tsx": {
      "module": "src/ui/mobile-status-pane.tsx",
      "exports": {
        "MobileStatusPane": "MobileStatusPane"
      }
    },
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
    "components/views/git/ChangedPathLabel.tsx": {
      "module": "src/ui/changed-path-label.tsx",
      "exports": {
        "ChangedPathLabel": "ChangedPathLabel"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Mobile Status pane | `apps/MobileStatusPane.tsx` | `src/ui/mobile-status-pane.tsx` mounts the section list only while visible and the section chooser independently, and sends todo demand even when the todo tool is currently unavailable | The host supplies the current scope, resolved section availability and presence, and the todo loader. |
```

## Lifted props

- `sessionId`, `directory`, and `repositoryEnabled` supply the current session selection, `useEffectiveDirectory`, and the inverse of `isChatDirectoryPath`, respectively. Absent means no session or directory and repository permitted.
- `layout` and `unavailableSections` supply `useWorkStatusSectionLayout` and `useUnavailableWorkStatusSections`. The fallback uses the admitted mobile hidden/order preferences, excludes Usage, and assumes no extension or other availability restrictions.
- `renderedSections` gives the rendered section count reported by `WorkStatusPresenceProvider`; absent uses the initial count of one until a host supplies presence.
- `onTodoDemand` acquires/releases the active `useLoadSessionTodos` scope. The host owns todo cache refresh, retries, and runtime eligibility.
- `sections` and `observeSessionRecord` carry optional section data and subscriptions through to `WorkStatusSectionList`. The pane supplies `onLeave` to its primary and pinned sections.
- `workStatusBackground` is the resolved `parts.workStatus.background` behind React's `data-theme-part="work-status"`; absence is transparent.

## Needs from other units

- `work-status-section-list` composes individual sections, including Tasks. It does not report aggregate presence or accept a shared leave/touch binding. Supply presence and touch behavior from the host; pass leave callbacks through the applicable section inputs.
- `work-status-sections-dialog` owns the dialog's reorder controls, checkboxes, focus and dismiss behavior. The mobile application state must also set the admitted `isMobile` flag so its changes go to the mobile preferences.

## React tests mapped

- `MobileStatusPane.tasks.test.tsx`: the native lifecycle fixture asserts demand has the current session and directory even if the todo tool is off, the refreshed text appears, a refresh while hidden reads nothing, and reopening reads again.
- `MobileStatusPane.tasks.test.tsx`: the native chooser asserts hidden Tasks make no read before opening, opening reads once, the Tasks toggle goes from unpressed to pressed, and the selected section displays its task text after Escape returns to Status.
- Choose sections is an enabled button when all sections are hidden, opens with press or Enter from keyboard focus, and is absent when a section is available even if it has no content.
