# file-mention-autocomplete registration

## packages/nsh/harness/Harness.tsx

```tsx
import { FileMentionAutocompleteFixture } from "./fixtures/file-mention-autocomplete";
```

```tsx
  ["file-mention-autocomplete", FileMentionAutocompleteFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { FileMentionAutocompleteFixture } from "./file-mention-autocomplete";
```

```ts
  ["file-mention-autocomplete", FileMentionAutocompleteFixture],
```

## packages/nsh/ui-units.json

The codemod could not draft this module (`React.forwardRef`), so it wrote no entry; the entry is:

```json
    "components/chat/FileMentionAutocomplete.tsx": {
      "module": "src/ui/file-mention-autocomplete.tsx",
      "exports": {
        "FileMentionAutocomplete": "FileMentionAutocomplete"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "apps",
  "code",
  "file",
  "file-image",
  "file-pdf",
  "folder-3-fill",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_apps from "./apps.svg";
import icon_code from "./code.svg";
import icon_file from "./file.svg";
import icon_file_image from "./file-image.svg";
import icon_file_pdf from "./file-pdf.svg";
import icon_folder_3_fill from "./folder-3-fill.svg";
```

```ts
  "apps": icon_apps,
  "code": icon_code,
  "file": icon_file,
  "file-image": icon_file_image,
  "file-pdf": icon_file_pdf,
  "folder-3-fill": icon_folder_3_fill,
```

The SVG files are committed (`node tools/icons.mjs` wrote them from packages/ui's sprite).

## packages/nsh/DOCUMENTATION.md

```md
| File mention autocomplete | `chat/FileMentionAutocomplete.tsx` | `src/ui/file-mention-autocomplete.tsx`: subagents (six without a query, then "type to search more"), the open files of the project, the debounced (180 ms) index and walk searches with folders, sessions for a query with a space, extension rows; the list held for a pending search, the selection kept on its row across answers, arrows that wrap, Enter and Tab pick, Escape closes, the mouse moves the selection; the loading row, the empty text, the keyboard hint off on mobile; a selected path that overflows scrolls once (marquee) over `overflow / 110` s after 200 ms, the label fades its last 24 pt | `FileMentionHandle` comes through a `ref` callback (no `forwardRef`); the stores and modules that are not shared are lifted props (see registration.md); a press outside does not close the list (NSH has a press-outside only on overlays; the composer closes it on blur), the height morph (`useHeightMorph`) is not ported, `data-mention-list` is the list's busy state |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `ref?: (handle: FileMentionHandle) => void` | `React.forwardRef` with `useImperativeHandle` |
| `directory?: string` | `useChatSearchDirectory()` of `@/hooks/useChatSearchDirectory` |
| `subagents?: FileMentionAgent[]` | `filterVisibleAgents(useConfigStore.agents)` of `@/stores/useAgentsStore`, without primary agents, sorted by name |
| `projectTabs?: { selectedPath, openPaths }` | `useFilesViewTabsStore.byRoot[projectRoot]` of `@/stores/useFilesViewTabsStore` |
| `onStaleRecentPath?: (projectRoot, filePath) => void` | `useFilesViewTabsStore.removeUnselectedOpenPath` |
| `statFile?: (filePath, { directory }) => Promise<{ isFile } \| null>` | `useRuntimeAPIs().files.statFile` of `@/hooks/useRuntimeAPIs` |
| `searchFiles?: (directory, query, limit, options) => Promise<ProjectFileSearchHit[]>` | `useFileSearchStore.searchFiles` of `@/stores/useFileSearchStore`; absent answers no files |
| `invalidateDirectory?: (directory) => void` | `useFileSearchStore.invalidateDirectory` |
| `showHidden?: boolean` | `useDirectoryShowHidden()` of `@/lib/directoryShowHidden` |
| `showGitignored?: boolean` | `useFilesViewShowGitignored()` of `@/lib/filesViewShowGitignored` |
| `sessions?: Session[]` | `rankSessionMentions` of `components/chat/sessionMentionResults.ts` over `useGlobalSessionsStore` after `ensureGlobalSessionsLoaded`, for the current query; listed only with `onSessionSelect`, as React |
| `extensionMentions?: GuestMention[]` | `searchGuestMentions` of `@/lib/guests/mentions` for the debounced query, when `guestsOfferMentions` for `useGuestScopeOf(directory)` (`@/hooks/useGuestScopeSync`), kept in scope by `keepGuestItemsInScope`; listed only with `onExtensionMentionSelect` |
| `guestIconSrc?: (guestId, icon) => string \| undefined` | `guestPackageIconSrc(guestId, icon, getRuntimeUrlResolver().authenticatedAsset)` (`@/lib/runtime-url`) |
| `displayPath?: (relativePath) => string` | `truncatePathMiddle(relativePath, { maxLength: 60 })` of `@/lib/utils`; absent shows the whole path, cut at its end |
| `mobileMaxHeight?: number` | `useMobileAutocompleteMaxHeight` of `components/chat/useMobileAutocompleteMaxHeight.ts` |

## Needs from other units

- `guest-rail-icon`: `GuestIcon` with React's `icon`, `iconSrc`, and `class` for `className`.

## Fixture notes

The NSH and React fixtures both forward ArrowDown, ArrowUp, Enter, Tab and Escape to the handle of `file-mention-start`, as the composer does, so `interactions.json` and the behavior test drive the keyboard. React's stores are set as its own test sets them (`useDirectoryStore`, `useConfigStore.agents`, `useFileSearchStore`, `useFilesViewTabsStore`, `useGlobalSessionsStore`); the extension rows need the guest service and are not in the fixture. The sessions are given to NSH in the order `rankSessionMentions` gives them for `fix the` (same match, newest first).

`file-mention-typed` puts a query field (`file-mention-typed-query`, 32 pt high) under the list in both fixtures, so a typed letter changes `searchQuery` as the composer does: the rows of `chat` stay while `chatx` searches, then the empty text shows. `file-mention-agents-query` (`doc`) shows the agent rows for a query (all matches, no search-more line) above the matching open file. `chat.css` in the `chat` answer draws the generic file icon.

React tests without an NSH assertion, and why: the index answer showing before the walk, an empty index answer waiting for the walk, the selection kept on the keyboard's or the mouse's row when rows join later, an arrow before the first answer, an older answer never shown for a newer query, a new letter aborting the previous walk, and the extension rows leaving a held list. Each needs a search whose two calls answer at chosen times, or a guest service; the fixtures' `searchFiles` answers both calls at once.

