# ui-block registration

### packages/nsh/harness/Harness.tsx

```ts
import { UiBlockFixture } from "./fixtures/ui-block";
  ["ui-block", UiBlockFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { UiBlockFixture } from "./ui-block";
  ["ui-block", UiBlockFixture],
```

### packages/nsh/ui-units.json

```json
    "components/chat/uiBlocks/UiBlock.tsx": {
      "module": "src/ui/ui-block.tsx",
      "exports": {
        "UiBlock": "UiBlock"
      }
    },
```

### packages/nsh/src/ui/icons/names.json and index.ts

```json
  "arrow-down",
```

```ts
import icon_arrow_down from "./arrow-down.svg";
  "arrow-down": icon_arrow_down,
```

`arrow-down.svg` is committed; `arrow-up` is already registered.

### packages/nsh/DOCUMENTATION.md

```md
| ui-block | `components/chat/uiBlocks/UiBlock.tsx` | `src/ui/ui-block.tsx` | Parses with `parseUiBlock` (catalog, admitted) and draws every catalog node: Stack, Row, Card (header badges, folded answered card, per-card note slot), Text, Badge, Callout, KeyValue, Table (as a Markdown table through `MarkdownContent`), Stat, Progress, Steps (row form when the measured width fits 112 px per step), BarChart, LineChart, Tabs (`SortableTabsStrip`, "Next" on a waiting page), Choice, Input, DateInput (`DatePicker` + `TimePill`), Slider, Details, Button, and extension nodes through `ExtensionBlockFrame`. React's `FormContext`, path/slot/box-depth contexts are NSH `context`s. Page and reply answers, note-only answers, field notes, frame answers and the draft save rule of `useReplyDraftPersistence` are kept. LineChart draws grid, area, lines and dots on a `Canvas`; the hover tooltip follows `onMouseMove`, a press picks the nearest label. Series colors are the theme's `chart-1`..`chart-5` tokens unless `seriesColors` is given. Not ported: the per-series hover from SVG paths (legend toggle and pick kept), the series `hover` focus while pointing at a line, CSS `oc-*` kit classes (mapped to theme classes), the image/visual export, and theme-mixed tile colors from `visualKit`. |
```

## Lifted props

- `draft`: `ReplyDraftStorage` (type from `hooks/useReplyDraftPersistence`); React's `useReplyDraftPersistence` effect is inlined.
- `offline`: React reads `useBlockDelivery` (not admitted) for the connection state; absent, the block is online.
- `extensionBlocks`: React's `useExtensionBlocks` (not admitted); absent, `NO_EXTENSION_BLOCKS`.
- `directory`: the session directory React's `MarkdownContent` reads from sync; absent, `""`.
- `seriesColors`: `seriesColor` from `components/chat/lib/visualKit` (not admitted); absent, theme `chart-*` tokens.
- `actions`, `onNotDrawn`, `host`: as in React.

## Needs from other units

- `markdown-renderer`: `MarkdownContent` with `content`, `singleTilde`, `mode="static"`, `settled`, `directory`, `className`.
- `extension-block-frame`: `ExtensionBlockFrame` with `block`, `args`, `complete`, `answered`, `answer`.
- `note-field`: `NoteField` (`value`, `disabled`, `onChange`, `onSubmit`, `rows`, `autoFocus`), `NoteOnlyButton` (`note`, `disabled`, `onAnswer`), `NoteToggle` (`onOpen`), `ShortTextarea` (`rows`, `value`, `placeholder`, `disabled`, `onChange`).
- `choice-field`: `Choice` taking `{ props: BlockValue }` and reading `FormContext` exported from `./ui-block`.
