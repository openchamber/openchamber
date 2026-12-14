## `packages/nsh/harness/Harness.tsx`

```tsx
import { BrowserFrameFixture } from "./fixtures/browser-frame";
  ["browser-frame", BrowserFrameFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { BrowserFrameFixture } from "./browser-frame";
  ["browser-frame", BrowserFrameFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/browser/BrowserFrame.tsx": {
      "module": "src/ui/browser-frame.tsx",
      "exports": {
        "BrowserFrame": "BrowserFrame"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Browser frame | `browser/BrowserFrame.tsx` | `src/ui/browser-frame.tsx`: frame surface and loading strip on the shared clock, quiet after the deadline and cleared by a late load | The host supplies the embedded page and load event through `renderFrame`. Native WebView has no matching iframe sandbox and this app does not grant WebView access. The frame uses the accessibility group role and the strip has no DOM `data-state`. |
```

## Lifted props

- `renderFrame?` replaces the DOM `<iframe>` and its `load` event from `components/browser/BrowserFrame.tsx`. The host supplies a renderer that receives `src`, `title`, and `onLoad`. The renderer owns the embedded page, its isolation, and its keyboard and pointer input. Without it, the frame is a white surface whose loading strip settles to the quiet state.
- `hooks/useDurationTicker.ts` needs no lifted prop. The strip uses NSH's existing shared clock.

Loading belongs to the mounted frame. A requested navigation or reload that needs a fresh loading strip mounts a new `BrowserFrame`, as React's `BrowserPane` does.

## Fixture coverage

The React fixture uses the real iframe in all states. It holds the loading and waiting states by intercepting the blank page's load event in the fixture. The loaded frame receives its browser event normally. The NSH headless fixture drives completion at the host boundary and uses a fake clock to cover both blink phases, reduced motion, timeout, and late completion.

The frame itself has no buttons, keyboard commands, or hover targets. Input inside an embedded page belongs to its renderer.
