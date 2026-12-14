# mobile-pill-composer registration

### packages/nsh/harness/Harness.tsx

```tsx
import { MobilePillComposerFixture } from "./fixtures/mobile-pill-composer";
```

```tsx
  ["mobile-pill-composer", MobilePillComposerFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { MobilePillComposerFixture } from "./mobile-pill-composer";
```

```ts
  ["mobile-pill-composer", MobilePillComposerFixture],
```

### packages/nsh/ui-units.json

```json
    "components/chat/composer/ui/MobilePillComposer.tsx": {
      "module": "src/ui/mobile-pill-composer.tsx",
      "exports": {
        "MobilePillComposer": "MobilePillComposer"
      }
    },
```

### packages/nsh/src/ui/icons/names.json

```json
  "time",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_time from "./time.svg";
```

```ts
  "time": icon_time,
```

### packages/nsh/DOCUMENTATION.md

```md
| Mobile pill composer | `chat/composer/ui/MobilePillComposer.tsx` | `src/ui/mobile-pill-composer.tsx`: the collapsed phone composer: the composer surface (`oc-composer-background`, the raised ring and shadow; a pill, or 20 pt corners with a top or bottom row), the attachment controls, the prompt that expands it (the draft, else the compact or select-a-session placeholder), the outage note, dictation with its shortcut tooltip, Stop (bare beside a draft, in the idle disc on an empty input) and the send disc (Queue with the clock while a run queues follow-ups, Send otherwise; idle and disabled during an outage) | The dark sheen (`oc-composer-sheen`, a 1% gradient) and the disc's hover tone are not drawn. `title` tooltips are NSH tooltips. `onMouseDown`/`onPointerDownCapture` (keeping the editor's focus on a stop tap) have no counterpart: the pill holds no editor |
```

## Lifted props

- `offline?: boolean`: `useChatActionUnavailable()` (`components/connection/connectionRecovery.ts`).
- `followUpBehavior?: "queue" | "steer"`: `useMessageQueueStore((state) => state.followUpBehavior)` (`stores/messageQueueStore.ts`). Absent, `queue`, the store's default.
- `dictationSupported?: boolean`: `!isVSCodeRuntime() && isDictationCaptureSupported()` (`lib/desktop`, `lib/dictation/use-dictation-audio-source`). Absent, supported unless `isVSCode`.
- `dictationShortcut?: string`: `formatShortcutForDisplay(getEffectiveShortcutCombo('toggle_dictation', shortcutOverrides), '')` (`lib/shortcuts`).
- The class props (`footerIconButtonClass`, `iconSizeClass`, `sendIconSizeClass`, `stopIconSizeClass`) take NSH classes from the caller, as React's take its own.

## Needs from other units

- `composer-attachment-controls` (`./composer-attachment-controls`): `ComposerAttachmentControls` with React's props and the `ComposerTrackerPicker` type.
