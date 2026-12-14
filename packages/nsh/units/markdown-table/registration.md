## `packages/nsh/harness/Harness.tsx`

```tsx
import { MarkdownTableCellFixture } from "./fixtures/markdown-table";
  ["markdown-table", MarkdownTableCellFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { MarkdownTableCellFixture } from "./markdown-table";
  ["markdown-table", MarkdownTableCellFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/markdown/MarkdownTable.tsx": {
      "module": "src/ui/markdown-table.tsx",
      "exports": {
        "MarkdownTableCell": "MarkdownTableCell",
        "MarkdownTable": "MarkdownTable"
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

```json
  "download",
  "expand-horizontal",
  "text-wrap",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_download from "./download.svg";
import icon_expand_horizontal from "./expand-horizontal.svg";
import icon_text_wrap from "./text-wrap.svg";
  "download": icon_download,
  "expand-horizontal": icon_expand_horizontal,
  "text-wrap": icon_text_wrap,
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Markdown table | `chat/markdown/MarkdownTable.tsx` | `src/ui/markdown-table.tsx`: `MarkdownTable` and `MarkdownTableCell` | Native rows replace HTML table layout. The host supplies settled measurements, saved widths and downloads. Browser export attributes and cross-row HTML spans have no native equivalent; rich cell content can be supplied as rendered children. |
```

## Lifted props

| Props | React source and default |
| --- | --- |
| `purpose`, `settled`, `tableWidthScope`, `chatTableExpansion` | `MarkdownPresentationContext`. The table shows its toolbar, treats the content as settled, and has no saved-width scope or chat expansion. |
| `inMainChat` | `ChatTranscriptContext`. The default is outside the main transcript. |
| `tableCellWrap`, `onTableCellWrapChange` | `useUIStore`. Wrap defaults to on. Without a store binding, the toggle updates this table. |
| `tableMeasurement` | `useMarkdownTableMeasurement` and the table's transcript geometry. Without it, cells use natural native widths and the table has no resize handles or expansion. Transient overflow uses the native scroll offset. |
| `columnWidths`, `onColumnWidthsChange` | `columnWidthMemory`. Without saved widths, the table uses fitted widths. Width changes persist for the mount until a host supplies a save callback. |
| `copied`, `copyText` | `useMarkdownCopyFeedback` and `lib/clipboard`. Native clipboard success displays the check for two seconds. A refused write has no success feedback. |
| `onDownload` | `MarkdownTable`'s browser download. The host receives the filename, MIME type and serialized text. Without a host handler, format selection closes the menu without writing a file. |
| `tableExports` | Streamdown serialization over rendered table cells. The table serializes the parsed node by default. A host that supplies custom children without a node must provide serialized output; the table skips a copy or download when the selected format has no source. |

## Needs from other units

- `button`: forwarding a tooltip to the button's own hover and focus target. The table uses an icon-only native trigger with the ghost tokens so that the tooltip and button share a target.
- `action-toolbar`: `PRESSED_CLASS`. The table uses the same selection classes until the port exports it.
- `row-tooltip`: the native entry point is `rowTooltip`, which attaches the tooltip to a native trigger.
- `scrollable-overlay`: horizontal scrolling and `outerStyle`. The table composes the landed horizontal `OverlayScroll` with its own frame.
- `column-resize-handle`: NSH exposes `adjustable` with a width value in place of a DOM separator.

## Fixture coverage

The shared interaction cases cover the wrap toggle, chat expansion, tooltips, copy and download menus, keyboard dismissal, and failed clipboard writes. React has no disabled table controls or visual error panel. Resize dragging and double-click reset run in the native behavior test because the shared interaction format has no drag or double-click step.

The React fixture uses real presentation and transcript providers, the wrap store, and saved column widths. It substitutes the clipboard boundary to cover success and failure. Fixed column measurements use controlled intrinsic widths in the reference fixture so both renderers begin with the same geometry. Arabic content exercises table direction independently of the app language.
