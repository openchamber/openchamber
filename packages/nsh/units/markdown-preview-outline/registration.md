# markdown-preview-outline registration

## packages/nsh/harness/Harness.tsx

```tsx
import { MarkdownPreviewOutlineFixture } from "./fixtures/markdown-preview-outline";
```

```tsx
  ["markdown-preview-outline", MarkdownPreviewOutlineFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { MarkdownPreviewOutlineFixture } from "./markdown-preview-outline";
```

```ts
  ["markdown-preview-outline", MarkdownPreviewOutlineFixture],
```

## packages/nsh/ui-units.json

```json
    "components/views/MarkdownPreviewOutline.tsx": {
      "module": "src/ui/markdown-preview-outline.tsx",
      "exports": {
        "MarkdownPreviewOutline": "MarkdownPreviewOutline"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| MarkdownPreviewOutline | `components/views/MarkdownPreviewOutline.tsx` | `src/ui/markdown-preview-outline.tsx`: heading filter, relative depth, empty messages, keyboard and pointer selection, Escape and outside dismissal. The preview supplies live headings, scrolling, focus and outside pointer-down events. | The preview host owns markdown scanning and window holds. The NSH test covers the result of a late hold through the live headings prop. The shared `Command` needs outline-specific row and empty-message styling and the cmdk accessibility semantics listed in the unit registration. |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `headings?: readonly PreviewHeading[]` | Ordered display results from `readPreviewHeadings` (`components/views/markdownPreviewHeadings.ts`), without the DOM element field. The preview supplies new results as the document changes and includes headings from blocks held while open (`hasMarkdownWindow` and `holdMarkdownBlocks` in `components/chat/markdown/markdownWindow.ts`). Omit for React's no-headings state. |
| `onSelectHeading?: (heading, index) => void` | `heading.element.scrollIntoView({ block: "start" })`. The host receives the heading and its index in the unfiltered document order. Without a target the outline still closes. |
| `onFocusContainer?: () => void` | `containerRef.current?.focus({ preventScroll: true })` after the close request from Escape or a selection. Omit when there is no focus target. |
| `subscribeOutsidePointerDown?: (dismiss) => () => void` | The preview host subscribes to pointer-down outside the panel, excluding its toggle, while the outline is open. The unit calls `onOpenChange(false)` without taking focus and unsubscribes on close. Omit when the host already owns outside dismissal or supplies no outside events. |

`containerRef` itself is dropped (an `HTMLDivElement`); `className` is `class`.

## Needs from other units

- `command` (`src/ui/command.tsx`): a test ID on the actual search field for direct focus and layout pairing. The interaction scenarios type on the autofocus target, and behavior tests can locate the field by its label.
- `command`: a row class override for React's `px-2 py-1 typography-meta`. The shared command uses `px-2 py-1.5` on the inner row.
- `command`: a style or slot for the empty message. React uses `px-3 py-4 typography-meta text-muted-foreground`; the shared command uses centered foreground text with `py-6`.
- `command`: React's named search `combobox` and separately named `listbox` (`Suggestions`, from cmdk) with an active descendant. The native search is a textbox and the shared command uses one label for search and list. All options and the search are enabled in React; the outline has no disabled state.

## Behavior coverage

| React test | NSH assertion |
|---|---|
| Lists headings in order, indented from the shallowest level | Heading names, increasing row coordinates and relative indentation, including RTL. |
| Picking a heading scrolls to it and closes | The exact heading and document index are sent before `onOpenChange(false)` and preview focus. |
| Escape closes the panel | The outline unmounts and the preview receives focus, even with a query. Reopening starts with a blank query. |
| An outside pointer press closes; a toggle press does not dismiss | The outside action still runs and focus is left alone. The toggle changes only the host's open state. |
| Takes the block hold once the document is windowed | The React fixture attaches a real `MarkdownWindow` after opening and waits for a distant heading made available by the hold. The NSH fixture supplies the resulting headings later; the test checks that they replace the empty message in the open outline. |
| Says so when the document has no headings | The empty result shows React's no-headings text and no options. |

## Test host

In the live app Tab goes from the search field to the next control after the outline. The test host visits the raised outline last, so its Tab goes through the preview before it reaches the toggle.
