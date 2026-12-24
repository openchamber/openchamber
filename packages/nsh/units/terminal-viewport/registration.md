# Registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { TerminalViewportFixture } from "./fixtures/terminal-viewport";
  ["terminal-viewport", TerminalViewportFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { TerminalViewportFixture } from "./terminal-viewport";
  ["terminal-viewport", TerminalViewportFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/terminal/TerminalViewport.tsx": {
      "module": "src/ui/terminal-viewport.tsx",
      "exports": {
        "TerminalViewport": "TerminalViewport"
      },
      "values": {
        "TerminalController": "TerminalController",
        "TerminalSurface": "TerminalSurface",
        "TerminalSurfaceFactory": "TerminalSurfaceFactory"
      },
      "hand": true
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Terminal viewport | `components/terminal/TerminalViewport.tsx` | `src/ui/terminal-viewport.tsx` on `nsh/base`'s `Terminal` and the shared context menu. A supplied surface supports selection, clipboard paste, and replay at the recorded PTY size. | The built-in terminal owns keyboard paste, scrollback, touch, and its ANSI palette. Its TypeScript ref exposes no selection range, programmatic paste, or size override for replay. Ghostty's browser font loading, canvas, separate scrollbar, and Capacitor keyboard bridge stay in React. |
```

## Lifted props

| Prop | Source and fallback |
|---|---|
| `createSurface` | `lib/ghostty/surface.ts`. React's existing factory seam takes the native `TerminalRef` and native context event data. With no factory, `nsh/base` runs the terminal and handles hardware input, IME, keyboard paste and scrolling. An adapter that implements `pasteFromClipboard` must check `isCurrent()` after the read and before forwarding text to the PTY. It owns the emulator's bracketed-paste encoding and the suppression of terminal replies to replayed output. Without an adapter, app Copy has no selection and app Paste uses the existing failure toast; the unit never sends bare clipboard text to the PTY as a fallback. |
| `mouseReporting` | The active application mouse-tracking result of `lib/ghostty/surface.ts`. The default is `false`, as at a fresh prompt. When `true`, the context menu yields to the terminal, and Shift+right-click overrides it. Native delivery of mouse bytes to the PTY is up to the renderer. |
| `monoFontReady` | The promise returned by `lib/fontLoader.ts` for the selected face. The adapter starts after it settles or 2 seconds have passed. Without a promise, it uses the host's available fonts immediately. |
| `provisionalSize` | The `{ cols, rows }` from React's `getProvisionalTerminalSize`, which measures a browser canvas. It is reported before the adapter starts, through `onProvisionalSize`, or `onResize` when that callback is absent. Without it, the native terminal's measured resize is the first report. |
| `openExternalUrl` | The host's validated open operation from `lib/url.ts`, used for links reported by a supplied surface. No host URL operation is requested when no handler was supplied. |

The existing `chunks` and `clipboard` props still carry the buffer and optional PRIMARY clipboard capability. Regular clipboard access uses NSH's `Clipboard`; errors use the ported toast.

## Needs from other units

- The landed `ContextMenu` takes a trigger node and reports a boolean open change. It exposes neither the trigger's cancellable pointer/touch event nor the popup's final-focus reason. The viewport guards desktop openings and restores terminal focus itself after selection or Escape. Surface-approved programmatic openings anchor to the trigger, so they do not carry the surface's exact pointer coordinate. The native trigger can also offer a platform keyboard context-menu gesture; React's canvas gate accepts only its surface-approved event.

## Reference fixtures

The Chromium fixture mounts `TerminalViewport` and its real Ghostty renderer. The fixture supplies selection text through React's surface seam so a selected Copy case also works in the batch's press-only interaction schema. A fixture action requests the real menu from the terminal surface on both sides; the headless test also exercises native secondary click and its Shift override. Both renderers paint the output, including the long RTL sample, as terminal cells. The dump compares the viewport and fixture frames and, through the scripted interactions, both menu rows; it does not compare cell metrics, cursor, selection paint, or the scrollbar.

The headless behavior cases cover the clipboard actions and PRIMARY ordering, mouse-reporting and touch gates, menu navigation and focus return, pending-paste invalidation, translated labels, history replacement and append, capped payload and PTY dimensions, provisional sizing before the font wait, in-place appearance updates, visibility, and disposal. The capped payload enters at the viewport boundary; the store's cap remains owned by React's store tests.

## Integrated host: why there is no `createSurface` adapter

The terminal screen (`src/app/terminal/terminal-host.tsx`) mounts the viewport without `createSurface`, and none can be written in TypeScript today: an adapter is a `TerminalSurface` over the native `Terminal`, and `nsh/base`'s `TerminalRef` (NSH 0.9.0: `node`, `write`, `reset`, `text`, `focus`, `clearInput`) is missing what React's surface contract needs. Each item below is a native capability of the terminal emulator, and the states that need it stay held until NSH (or our Rust emulator through `TerminalEmulatorFactory`) exposes it:

| `TerminalSurface` member | What it needs from the native terminal | Held behaviour |
|---|---|---|
| `getSelection`, `getSelectionPosition` | the selected text and the start and end rows of the selection | app Copy (header and context menu) and Attach selection: with no adapter Copy has nothing to copy and Attach attaches nothing |
| `pasteFromClipboard` | writing text into the emulator as a paste, so the emulator applies bracketed-paste framing when the program asked for it | app Paste (touch header button, context menu); keyboard paste already works inside the emulator |
| `resetAndWrite(data, size)` | a reset that replays a snapshot at the PTY's recorded size, and a way to drop the emulator's replies to replayed output instead of sending them through `onData` | snapshot replay at the recorded size; without it replay uses `reset` + `write` at the view's size |
| `selectWordAt`, `extendSelectionTo`, `scrollLines` | selecting by cell and scrolling by lines from the app | touch selection and the touch scroll gesture (`terminal-viewport-touch`) |
| mouse tracking state (`mouseReporting`) | whether the running program enabled mouse reporting | the context menu yielding to the program, with Shift, Control or Command+secondary click overriding it |

`setTheme`, `setFont`, `setVisible`, `fit`, `refresh`, `focus` and `dispose` have native counterparts (the `Terminal` props, `TerminalRef.focus`, unmounting), so they need nothing new.
