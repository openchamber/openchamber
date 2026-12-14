# composer-dictation registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ComposerDictationFixture } from "./fixtures/composer-dictation";
```

```tsx
  ["composer-dictation", ComposerDictationFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ComposerDictationFixture } from "./composer-dictation";
```

```ts
  ["composer-dictation", ComposerDictationFixture],
```

## packages/nsh/ui-units.json

```json
    "components/dictation/ComposerDictation.tsx": {
      "module": "src/ui/composer-dictation.tsx",
      "exports": {
        "ComposerDictation": "ComposerDictation"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "send-plane-2",
```

## packages/nsh/src/ui/icons/index.ts

Written by `node tools/icons.mjs`; `send-plane-2.svg` is committed.

```ts
import icon_send_plane_2 from "./send-plane-2.svg";
```

```ts
  "send-plane-2": icon_send_plane_2,
```

## packages/nsh/theme/derived.json

The phone overlay's glass layer is `.oc-surface-floating` (`design-system.css`): the elevated fill in light themes, 40% of the way from the chat background to it in dark ones. The unit draws it as `bg-oc-surface-floating`; add the token, then run `node theme/codegen.mjs`:

```json
    "oc-surface-floating": {
      "light": "var(--surface-elevated)",
      "dark": "color-mix(in oklab, var(--surface-elevated) 40%, var(--surface-background))"
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| ComposerDictation | `components/dictation/ComposerDictation.tsx` | `src/ui/composer-dictation.tsx`: the mic with its shortcut tooltip, and the overlay for recording (listening, duration, blinking dot, waveform, cancel / insert / send), model download progress, a recording warning, uploading (processing, cancel) and failure (error, discard, retry, insert of a salvaged transcript); one recording owner across composers, Enter confirms and Escape cancels the owned recording, the shortcut starts or confirms, start-only requests never confirm, read-only and message-selection composers insert instead of sending | The dictation engine, settings, contexts and the toggle event are lifted props (see registration.md). The salvaged transcript's height reporting measures the content with `onLayout` instead of `ResizeObserver` and reads the area's padding from the classes it sets. The real footer's height (`[data-chat-input-footer]`) is the `footerHeight` prop. `keepKeyboardFocusProps` (no focus steal on press) is `focusable={false}`. The phone morph's content fade (`oc-composer-morph-content-fade`) belongs to the composer's morph animation, not ported here. The React fixture draws only the idle mic states: the overlay needs `useDictation`'s live microphone and server stream, which the reference page cannot run, so the overlay states are NSH-only (`host.params.overlay = "1"`) and proved by the behavior test. React tests without a counterpart: "without composer focus the shortcut starts only the main composer" and "a collapsed mobile composer can start without a mounted editor" pick the composer from the DOM focus and form; the host that sends `toggleRequest` makes that choice |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `dictation?: ComposerDictationEngine` | `useDictation({ onTranscript })` (`hooks/useDictation.ts`, microphone and server stream): its state and actions, with `onTranscript(listener)` to receive the transcript the unit routes to `onInsert` or `onInsertAndSend` |
| `supported?: boolean` (default: an engine is given) | `!isVSCodeRuntime() && isDictationCaptureSupported()` (`lib/desktop`, `lib/dictation/use-dictation-audio-source`) |
| `dictationEnabled?: boolean` (default `false`) | `useConfigStore.dictationEnabled` |
| `dictationAutoSend?: boolean` (default `false`) | `useConfigStore.dictationAutoSend` |
| `promptReadOnly?: boolean` | `ComposerPromptReadOnlyContext` (`lib/dictation/composerRecording`) |
| `selectingMessages?: boolean` | `ComposerUnderMessageSelectionContext` (`lib/dictation/composerRecording`) |
| `dictationShortcut?: string` (default `""`) | `formatShortcutForDisplay(getEffectiveShortcutCombo("toggle_dictation", useUIStore.shortcutOverrides), "")` (`lib/shortcuts`, `useUIStore`) |
| `downloadPercent?: number \| null` | `useModelDownloadProgress`: the 2 s poll of `/api/dictation/status` through `runtimeFetch` for `useConfigStore.sttLocalModel` |
| `footerHeight?: number \| null` | the height of the closest `[data-chat-input-footer="true"]`, measured when the overlay opens |
| `toggleRequest?: { id, startOnly? }` | the `openchamber:dictation-toggle` window event with the composer the host chose; a new `id` is one toggle |
| `onRecordingChange?: (view \| null, actions)` | `useComposerRecordingPublication` (`hooks/useComposerRecordingPublication`, `lib/dictation/composerRecording` store): the view while not idle, `null` when idle, with stable actions |

`useWaitingBlink` (`hooks/useDurationTicker`) is a 1 s interval in the unit that dims the dot to `opacity-40` (`.waiting-dim`). `useThemeSystem` colors are the tokens `text-surface-foreground`, `text-surface-muted-foreground`, `text-status-error`, `text-status-warning`, `bg-status-error`.

## Needs from other units

- `dictation-waveform` (`src/ui/dictation-waveform.tsx`, not written yet): `DictationWaveform` with React's `subscribeLevel` and `class` for React's `className`.
