# Markdown export registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { SessionMarkdownExportFixture } from "./fixtures/use-session-markdown-export";
import { sessionMarkdownExportStates } from "../src/ui/use-session-markdown-export.states";

  ...sessionMarkdownExportStates.map(({ id }): [string, typeof SessionMarkdownExportFixture] => [id, SessionMarkdownExportFixture]),
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { SessionMarkdownExportFixture } from "./use-session-markdown-export";
import { sessionMarkdownExportStates } from "../../../src/ui/use-session-markdown-export.states";

  ...sessionMarkdownExportStates.map(({ id }): [string, typeof SessionMarkdownExportFixture] => [id, SessionMarkdownExportFixture]),
```

## `packages/nsh/ui-units.json`

```json
    "components/session/sidebar/sessions/useSessionMarkdownExport.tsx": {
      "module": "src/ui/use-session-markdown-export.tsx",
      "exports": {
        "useSessionMarkdownExport": "useSessionMarkdownExport"
      },
      "hand": true
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Markdown export | `packages/ui/src/components/session/sidebar/sessions/useSessionMarkdownExport.tsx` | `src/ui/use-session-markdown-export.tsx` | Header and sidebar use the same complete history reader and descendant lookup. The web host downloads the Markdown; native desktop saves it through its system dialog. The fixture can replace those operations. The Chromium checkbox is drawn with the native checkbox primitive. |
```

## Lifted props

| Option | React source and absent behavior |
|---|---|
| `activeSessionTreeFromCache` | `components/session/sidebar/sessions/sessionSubtreeActions.ts`. Called with the requested session after lineage is ready. With no cached tree, a supplied tree with descendants wins; otherwise the session is a leaf. |
| `childSessionsWindowed` | `stores/childSessionsWindow.ts`. Defaults to false, as before windowing support is known. |
| `ensureLineageLoaded` | `sync/session-children-window.ts`. Required when windowing is on. If missing, export stops with the history error. |
| `loadExportRecords` | `sync/use-sync.ts`, result of `useSessionMessageRecordsForExport`. Returns complete history for the directory and session, `null` if the runtime changed, or rejects on load failure. A missing loader gives the history error. |
| `formatSessionAsMarkdown`, `buildExportFilename` | `lib/exportSession.ts`. The host supplies the existing formatter and filename results. If either is missing, the hook reports “Nothing to export” and writes no file. |
| `saveAsMarkdownDesktop`, `downloadAsMarkdown` | `lib/exportSession.ts`. The save result is a path or `null` to use the download callback. Without a working destination, the hook reports “Nothing to export” and never reports success. |
| `revealExportedMarkdown`, `exportRevealLabelKey` | `lib/exportSession.ts`. A missing reveal callback reports the existing reveal error. The label falls back to the matching key for the host OS. |
| `sheet` | `lib/device.ts`, the `useDeviceInfo` and `useTabletLayout` result used by `components/ui/dialog.tsx`. By default, phones show the sheet; other hosts show the centered dialog. |

In web, hosted mobile and Capacitor, React downloads when desktop save is unavailable. Electron and VS Code can return a saved path and offer to reveal it. NSH takes both destinations from its host so the port neither opens a browser download nor writes a file directly.

## States and controls

The fixture IDs select one state per page so modals do not compete for focus. Use each state's `width` for both captures, especially the 296-point narrow state. Arabic uses the existing catalogs. The loading state intentionally shows only the fixture's trigger, and the error and success states go through the actual toaster. The unchecked option is reached by the interaction player.

The modal initially gives no control the focus. Tab moves to the checkbox, Cancel and Export before cycling. Space toggles the checkbox, Enter leaves it unchanged, and pressing the box or its label toggles once. Cancel, Escape and an outside press dismiss without loading history. Export closes the modal and starts one export. Cancel and Export are buttons; the checkbox is named by its visible label and reports its checked state. The source has no disabled controls inside the dialog.

There are no neighboring tests for `useSessionMarkdownExport`. The tests of the standalone Markdown formatter remain with `lib/exportSession.ts`; the NSH test checks the exact records and descendants handed to that formatter.
