# composer-footer registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ComposerFooterFixture } from "./fixtures/composer-footer";
```

```tsx
  ["composer-footer", ComposerFooterFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ComposerFooterFixture } from "./composer-footer";
```

```ts
  ["composer-footer", ComposerFooterFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/composer/ui/ComposerFooter.tsx": {
      "module": "src/ui/composer-footer.tsx",
      "exports": {
        "ComposerFooter": "ComposerFooter"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| ComposerFooter | `components/chat/composer/ui/ComposerFooter.tsx` | `src/ui/composer-footer.tsx`: the composer's footer: attachment controls, permission auto-accept, session goal and its objective counter (not in a BTW composer), the waiting-for-OpenCode note, model controls (agent only for a parallel run, the BTW or pinned selection otherwise), dictation, and the send / stop buttons (a parallel run's launch needs two runs); on a phone a 48 pt row with the mic button instead of the dictation overlay trigger | `React.memo` wrappers have no counterpart. The `data-chat-input-footer` / `data-dictation-chain` markers (DOM hooks the dictation overlay measures and hides by) are not ported: the dictation unit takes `footerHeight` from the host. The startup note's `title` is a tooltip and an accessibility hint. Dictation support and the dictation shortcut text are lifted props, and the dictation engine reaches `ComposerDictation` through `dictationProps`; `dictationEnabled` comes from `useConfigStore` through the state binding |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `dictationSupported?: boolean` (default `false`) | `!isVSCodeRuntime() && isDictationCaptureSupported()` (`lib/desktop`, `lib/dictation/use-dictation-audio-source`) |
| `dictationShortcut?: string` | `formatShortcutForDisplay(getEffectiveShortcutCombo("toggle_dictation", useUIStore.shortcutOverrides), "")` (`lib/shortcuts`) |
| `dictationProps?: Partial<ComposerDictationProps>` | the lifted props of `composer-dictation` (its engine, settings and toggle requests), passed through |

## Needs from other units

- `composer-attachment-controls`, `permission-auto-accept-button`, `session-goal-button` (`SessionGoalButton`, `SessionGoalObjectiveCounter`), `model-controls`, `composer-action-buttons` (not written yet): React's props, with `class` for React's `className` on `ModelControls`.
- `composer-dictation` (written on its own branch): its `ComposerDictationProps` type.
