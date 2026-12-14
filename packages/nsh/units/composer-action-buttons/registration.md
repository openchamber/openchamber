# Composer action buttons

The reference fixture uses separate entries for the offline, steer, and VS Code states because the React component reads page-wide stores and runtime configuration. Capture `composer-action-buttons-offline`, `composer-action-buttons-steer`, and `composer-action-buttons-vscode` alongside the primary fixture. The offline fixture uses Arabic and the steer fixture opens the actual Send tooltip with keyboard focus.

Capture the primary React layout files before the behavior and snapshot tests load. Shortcut tooltip sequences check the contents while open in the behavior test and capture the layout after Escape. The unit dump concatenates the React tooltip's separate labels and key text, while the native dump reports them individually. Single-label tooltips are captured open.

## Lifted props

| Prop | React source | Default |
|---|---|---|
| `offline` | `components/connection/connectionRecovery.ts`, `useChatActionUnavailable` | `false` |
| `isVSCode` | `lib/desktop.ts`, `isVSCodeRuntime` | `false` |
| `followUpBehavior` | `stores/messageQueueStore.ts`, `followUpBehavior` | `"queue"` |
| `abortShortcut` | `lib/shortcuts/index.ts`, `formatShortcutForDisplay` and `getEffectiveShortcutCombo`. The latter reads `stores/useUIStore.ts` shortcut overrides in React, where `abort_run` is fixed. | `"Esc Esc"` when `escapeStops` is true |

## packages/nsh/harness/Harness.tsx

```tsx
import { ComposerActionButtonsFixture, ComposerActionButtonsOfflineFixture, ComposerActionButtonsSteerFixture, ComposerActionButtonsVSCodeFixture } from "./fixtures/composer-action-buttons";
  ["composer-action-buttons", ComposerActionButtonsFixture],
  ["composer-action-buttons-offline", ComposerActionButtonsOfflineFixture],
  ["composer-action-buttons-steer", ComposerActionButtonsSteerFixture],
  ["composer-action-buttons-vscode", ComposerActionButtonsVSCodeFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ComposerActionButtonsFixture, ComposerActionButtonsOfflineFixture, ComposerActionButtonsSteerFixture, ComposerActionButtonsVSCodeFixture } from "./composer-action-buttons";
  ["composer-action-buttons", ComposerActionButtonsFixture],
  ["composer-action-buttons-offline", ComposerActionButtonsOfflineFixture],
  ["composer-action-buttons-steer", ComposerActionButtonsSteerFixture],
  ["composer-action-buttons-vscode", ComposerActionButtonsVSCodeFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/composer/ui/ComposerActionButtons.tsx": {
      "module": "src/ui/composer-action-buttons.tsx",
      "exports": {
        "ComposerActionButtons": "ComposerActionButtons"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "time",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_time from "./time.svg";
  "time": icon_time,
```

## packages/nsh/theme/derived.json

Regenerate `theme/themes/*.theme.json` in the verification batch for the new hover token.

```json
    "oc-action-disc-hover": {
      "light": "color-mix(in srgb, var(--surface-foreground) 90%, var(--surface-background))",
      "dark": "color-mix(in srgb, var(--surface-elevated-foreground) 90%, color-mix(in oklab, var(--surface-elevated) 40%, var(--surface-background)))"
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Composer action buttons | `chat/composer/ui/ComposerActionButtons.tsx` | `src/ui/composer-action-buttons.tsx`: Send, Queue, Stop and reconnect states | NSH has no form submission, so native desktop Send calls `onPrimaryAction` directly. Double Escape belongs to the composer. Long-press hints use the mobile layout or phone and tablet device types; desktop press events do not distinguish touch and pen from mouse. |
```
