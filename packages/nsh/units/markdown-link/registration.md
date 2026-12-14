# markdown-link registration

### packages/nsh/src/ui/icons/names.json

```json
  "download",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_download from "./download.svg";
  "download": icon_download,
```

### packages/nsh/harness/Harness.tsx

```tsx
import { MarkdownLinkFixture } from "./fixtures/markdown-link";
  ["markdown-link", MarkdownLinkFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { MarkdownLinkFixture } from "./markdown-link";
  ["markdown-link", MarkdownLinkFixture],
```

### packages/nsh/ui-units.json

```json
    "components/chat/markdown/MarkdownLink.tsx": {
      "module": "src/ui/markdown-link.tsx",
      "exports": {
        "MarkdownInlineCode": "MarkdownInlineCode",
        "MarkdownLink": "MarkdownLink"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| Markdown link and inline code | `chat/markdown/MarkdownLink.tsx` | `src/ui/markdown-link.tsx`: `MarkdownInlineCode` (the code chip, or an underlined button that opens a confirmed file) and `MarkdownLink` (plain text for copy and image; a guest identifier's button; attachment citations, extension install button, session and reference chips, agent mentions, skill chips, and the link itself with its favicon, middle click and the loopback preview button) | These are Streamdown's components: they read a HAST `node` and `MarkdownPresentationContext`, which NSH's markdown (`TextView`) does not give a component, so every decision the node and the context feed comes in as a prop (Lifted props). The attachment's file type symbol from the sprite (`#iconId`) is the `file-text` icon. `onDragStart` on app links has no counterpart. Not used by `markdown-renderer-impl` while `TextView` draws links itself |
```

## Lifted props

| Prop | Of | Stands for | Absent |
|---|---|---|---|
| `text?: string` | `MarkdownLink` | `markdownLinkText(node)` (`components/chat/markdown/markdownLinkActions.ts`) | The children when they are text |
| `purpose?` | `MarkdownLink` | `useMarkdownPresentation().purpose` (`MarkdownPresentationContext.tsx`) | Screen |
| `guestIdentifier?`, `guestAction?(identifier)` | `MarkdownLink` | `node.properties.dataOcGuestLink` and `markdownGuestIdentifier(claimGuestIdentifier(…), guest, scopePaths, t)` with `activateMarkdownGuestIdentifier` | A plain link |
| `classify?(href)` | `MarkdownLink` | `classifyMarkdownHref(href, presentation, useRevealMarkdownPath())` | A plain link |
| `confirmedFile?(probe, kind)` | both | `useConfirmedInlineFile` (`hooks/useMarkdownFileLink`) | No file |
| `activate?(href, text, path, modifiers)` | `MarkdownLink` | `openMarkdownDocumentLink` and `activateMarkdownHref` with `useOpenMarkdownFile`, `useOpenChatLink`, `useRevealMarkdownPath` | `openUrl` |
| `activateAux?(href, kind)` | `MarkdownLink` | `activateMarkdownAuxHref` | Nothing |
| `mentionChip?(session)`, `referenceLink?(href)` | `MarkdownLink` | `SessionMentionChipsContext` with `sessionLinkKey`, `ReferenceLinkChipsContext` | No chips |
| `faviconUrl?(href)` | `MarkdownLink` | `getExternalFaviconUrl` (`lib/url`) | No favicon |
| `showPreview?(href)`, `openPreview?(href)` | `MarkdownLink` | `loopbackPreview && isLoopbackHttpUrl(href) && directory && !(isDesktopShell() && openLinksInBrowserPanel)`, `useUIStore.getState().openContextPreview(directory, href)` | No preview button |
| `installExtension?(install)` | `MarkdownLink` | `requestGuestInstall` (`lib/guests/install-request`) | Nothing |
| `isReference?` | `MarkdownLink` | `node.properties.dataOcReference !== undefined` | `false` |
| `openFile?(raw, path, external)`, `tapChecksFile?(raw)`, `openTappedFile?(raw)` | `MarkdownInlineCode` | `useOpenMarkdownFile`, `fileNavigation && !fileReferences && resolveMarkdownFile(raw, directory) !== null`, `useOpenTappedMarkdownFile` | Nothing opens |

## Needs from other units

- session-mention-chip-button: `SessionMentionChipButton({ chip, target })`.
- reference-link-chip-button: `ReferenceLinkChipButton({ chip, url })`.
