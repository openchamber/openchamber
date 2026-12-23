# scheduled-task-editor-dialog: registration

### packages/nsh/harness/Harness.tsx

```tsx
import { ScheduledTaskEditorDialogFixture } from "./fixtures/scheduled-task-editor-dialog";
```

```tsx
  ["scheduled-task-editor-dialog", ScheduledTaskEditorDialogFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { ScheduledTaskEditorDialogFixture } from "./scheduled-task-editor-dialog";
```

```ts
  ["scheduled-task-editor-dialog", ScheduledTaskEditorDialogFixture],
```

### packages/nsh/ui-units.json

```json
    "components/session/ScheduledTaskEditorDialog.tsx": {
      "module": "src/ui/scheduled-task-editor-dialog.tsx",
      "exports": {
        "ScheduledTaskEditorDialog": "ScheduledTaskEditorDialog"
      }
    },
```

### packages/nsh/src/ui/icons/names.json

```json
  "shield-check",
  "target-fill",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_shield_check from "./shield-check.svg";
import icon_target_fill from "./target-fill.svg";
```

```ts
  "shield-check": icon_shield_check,
  "target-fill": icon_target_fill,
```

The SVG files for these names under `src/ui/icons/` are committed.

### packages/nsh/DOCUMENTATION.md (Units table row)

```md
| scheduled-task-editor-dialog | `components/session/ScheduledTaskEditorDialog.tsx` | `src/ui/scheduled-task-editor-dialog.tsx` | Providers, the current model and agent, `loadProviders`/`loadAgents` are the admitted `useConfigStore`; `isMobile` and the time and week-start preferences are the admitted `useUIStore` (preferences go through the date-time unit's `calendarPreferences`, the port of `useCalendarPreferences`); the project path is the admitted `useProjectsStore`. The draft model, cron helpers, target list, git-repository check and the timezone list are lifted (below). On a phone the form is a `MobileOverlayPanel`, otherwise a `Dialog` with a scrolling body. Base UI selects are NSH `Select`s with `options`; the task name keeps `maxLength={80}` by trimming the typed value. Next cron runs are formatted with the intl port's `DateTimeFormat` in the task's time zone. `sm:grid-cols-2` grids are `sm:flex-row` with `sm:flex-1` cells (weekdays take the whole row). `w-[90vw]` is `w-[90%]` of the window layer and `max-h-[85vh]` is `max-h-[${Math.round(windowSize().height * 0.85)}px]` of the window height (as `space-access-dialog`); `!max-w-[720px]` is `max-w-[720px]`. Not ported: the prompt's caret position (NSH `Textarea` reports no selection, so autocomplete reads and inserts at the end of the text) and forwarding Enter/arrows/Escape/Tab to the open autocomplete (the textarea has no key handler; the autocomplete units handle their own keys); keeping the dialog open while a select popup is open (`hasOpenFloatingMenu`; NSH popups close first on their own); `sr-only` description (it is `accessibilityDescription`); `htmlFor`/`id` pairs. |
```

## Lifted props

| Prop | Stands for (packages/ui module) | Absent |
|---|---|---|
| `drafts.toDraft`, `drafts.validate`, `drafts.buildPayload` | `toDraft`, `validateDraft`, `buildScheduledTaskPayload` (`components/session/scheduledTaskEditorDraft.ts`) | an empty daily draft from the config store's current model and agent; no validation; an empty payload |
| `cron.isValid`, `cron.nextRuns`, `cron.examples` | `isValidCronExpression`, `getNextRuns`, `CRON_EXAMPLES` (`lib/cron.ts`) | no validation message, no next runs, no examples |
| `targetsOf(projectId)` | `useScheduledTaskTargets({ open, projectId })` (`components/session/useScheduledTaskTargets.ts`) | no sessions, loaded |
| `isGitRepository(projectPath)` | `useBranchOptions(projectPath).isGitRepository` (`components/multirun/BranchSelector.tsx`) | unknown: no "not a repository" note, `runInWorktree` sent as drafted |
| `timezones` | `Intl.supportedValuesOf('timeZone')` mapped by `canonicalizeTimezone` | React's fallback list, canonicalized |

## Needs from other units

- Not written yet, used with React's names and props (`className` as `class`, `onClick` as `onPress`): `model-selector` (`ModelSelector`), `commands-agent-selector` (`AgentSelector`), `command-autocomplete` (`CommandAutocomplete`, `CommandInfo`), `file-mention-autocomplete` (`FileMentionAutocomplete`), `snippet-autocomplete` (`SnippetAutocomplete`), `multirun-branch-selector` (`BranchSelector`), `scheduled-task-target-picker` (`ScheduledTaskTargetPicker`), `scheduled-task-editor-fields` (`FieldLabel`, `ScheduledTaskCheckField`), `settings-section` (`SettingsStackedField`). The autocompletes take no `ref`.
