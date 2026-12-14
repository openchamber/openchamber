# Registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { ExtensionBlockFrameFixture } from "./fixtures/extension-block-frame";
  ["extension-block-frame", ExtensionBlockFrameFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { ExtensionBlockFrameFixture } from "./extension-block-frame";
  ["extension-block-frame", ExtensionBlockFrameFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/uiBlocks/ExtensionBlockFrame.tsx": {
      "module": "src/ui/extension-block-frame.tsx",
      "exports": {
        "ExtensionBlockFrame": "ExtensionBlockFrame"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Extension block frame | `packages/ui/src/components/chat/uiBlocks/ExtensionBlockFrame.tsx` | `src/ui/extension-block-frame.tsx`: deferred rendering, saved height, answer forwarding, and a translated error boundary | The native guest host supplies the sandboxed pane and visibility. The frame does not load browser chunks, open an iframe, or process guest messages. `UiBlock.extension.test.tsx` replaces the frame; its parent form and delivery tests stay with `UiBlock`. |
```

## Lifted props

- `onScreen`: replaces the frame's `IntersectionObserver` and DOM ref. The transcript supplies visibility. Without an observer, the frame treats itself as visible, as React does. The first visible state stays latched until unmount.
- `renderBlockPane`: replaces `@/components/layout/LazyPluginPane` and its Suspense loader. The host supplies a renderer for the block surface. A pending renderer can return `null`. Without a renderer, a completed visible frame shows the frame's translated load failure.
- `nested`: replaces the descendant selector in `@/components/chat/lib/visualKit`; pass it when this frame sits inside another box from that kit.

## Needs from other units

- `plugin-pane`: the guest host needs a renderer for `surface="block"` with the `block.call`, `block.entry`, `block.answer`, and `onResize` contract. It owns loading, retry, the guest sandbox, accessibility inside the guest, and authorization for messages from it.

The NSH fixture registers its three Ukrainian strings from the generated catalog so the layout tools can draw it from bytecode alone.
