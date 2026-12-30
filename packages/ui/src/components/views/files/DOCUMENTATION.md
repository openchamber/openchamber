# File tree loading and visibility

## Ownership

This module owns shared file-tree behavior, file-editor handoffs and artifact
previews. `FilesView` and the sidebar and mobile containers own their layout;
runtime APIs own filesystem access, and `lib/codemirror` owns text-editor aids.

## Invariants

- Folder disclosure releases pinned rows even when loading fails or no rows
  appear. Closing ghosts retain their final clipped state until removal, so
  they cannot flash back after the animation ends.
- Content-search callers debounce the query before passing it to the hook.
  Search-result paths retain left-to-right marks inside the RTL folder label,
  so a leading dot stays beside its name.
- File paths retain trailing whitespace when resolving Git baselines because
  that whitespace can belong to the filename. Change batches preserve the
  caller's root spelling, including Windows drive-letter case.
- Folder badges count files by Git status letter. Diff-style `+` and `-`
  labels would imply counts of changed lines.

## Directory snapshots

`FilesView` and `SidebarFilesTree` keep directory snapshots in component state.
`DirectoryRequests` owns shared in-flight reads and supersession. Repeated
same-path callers await the same request; an explicit mutation refresh can
replace it. Scope changes and unmount clear the coordinator, so old completions
cannot publish or remove a newer request's slot. Callers also check runtime
identity at completion.

Directory arrays retain their references when every rendered field and ordering
matches. `fileTreeStatus.ts` builds path and ancestor indexes once per Git
snapshot. Open-file membership has its own set, so changing tabs does not
rebuild the Git index.

Directory listings follow the "Show gitignored files" setting: `SidebarFilesTree`,
`FilesView`, and the mobile `MobileFilesSurface` ask the runtime for
`respectGitignore` unless the user has chosen to show gitignored entries, so the
server's `git check-ignore` filter decides what appears inside a Git repository.
Outside a repository no entries are ignored, so the hardcoded `node_modules`
name filter remains as a fallback. Search already follows the same setting.

## Searching

The field above the sidebar tree searches file names, as it always did. Where
the runtime has `files.searchContents` (web and desktop; VS Code has its own
search and the mobile browser keeps name search), the search icon is a menu
that switches the field to file contents. In that mode the placeholder changes,
a `.*` toggle at the end of the field makes the query a regular expression, and
the results replace the tree as one card per matching line: the file and its
folder on top with the line number, the line below with the matches marked and
an ellipsis where the server cut its start. A click opens the file at that line
as a preview, a double-click as a pinned tab (`openContextFileAtLine` with
`preview`), and a card drags into the chat like a name result. The hook
(`useFileContentSearch`) sends the debounced query with the tree's hidden and
gitignored settings, aborts the request a new query replaces so the server ends
its ripgrep process, and never lets a late answer land. An answer belongs to
the directory it was asked in: the render that changes the directory already
returns no hits from the old one. The standalone
find-in-files palette (`FileContentSearchPalette`, `mod+k f`) uses the same
hook with its own scope toggles. It starts with `.gitignore` respected and hidden
entries skipped, and the user can include either per search, so a search from
the main window never scans build output or dependency trees by default.
"Showing the first N
matches" follows the list when the server's limit was hit, and the row says so
when the server stopped at its deadline, when the regular expression is invalid
(with ripgrep's reason), when the server has no ripgrep, or when the search
failed; none of these is shown as an empty result. The server side is in
`packages/web/server/lib/fs/DOCUMENTATION.md`.

`FilesView` is the open file's editor and has no tab row of its own. On the
desktop it neither loads nor constructs a tree. In the context panel the
panel's tab strip owns the open files: closing
a file from the editor (Cmd/Ctrl+W in the desktop app, which the window menu
turns into `openchamber:close-tab` through `lib/closeTabTarget.ts`, or the
unsaved-changes prompt that may come first) goes through `onCloseFile` to
`closeContextFile`, which closes that tab exactly as its close button does. Mobile
retains its tree. Opening a file replaces the tree in the same scroll area on a
phone, so the tree keeps its offset per workspace root and returns to it before
repainting; a search's results and a folder child's listing are their own lists
(`memoryKey` on the tree's scroller). A root read still loading or failed,
search results of another folder or query, a failed search, and a cleared
search's rows still on screen are not the list. The context panel passes actual
visibility, including the panel's open state, its active tab, and the editor
toggle, to each file surface.
Hidden surfaces retain drafts, loaded content and scroll state. Unfinished
comments outlive the surface itself (`lib/unfinishedComments.ts`). Hidden
surfaces stop directory and file metadata polling; reopening checks freshness once before
normal polling resumes. The visible open file is watched by OpenCode
(`lib/watchedFiles.ts`, OpenCode 2.2): its `filesystem.changed` event starts
the same freshness check at once, and the check otherwise runs every 30
seconds instead of every 2, only to cover a watch OpenCode lost. A file
outside the project folder, or an OpenCode that refuses the watch, keeps the
2-second poll. An open plan in the repository is watched the same way. Autosave is independent of visibility.

Background polling never supersedes an in-flight directory read. Explicit
refresh after file mutations does. Each directory failure remains local and
preserves its previous successful snapshot.

Opening a file outside the workspace reads it directly through the active
runtime, on the desktop and on the phone. Chat navigation and file
loading do not request native file grants. Server-backed text reads and metadata
requests have a 30-second deadline, including response-body reads, so a stalled
request reaches the existing error handler instead of leaving loading pending.

A file that cannot be read, a missing one included, stays selected and shows
the read error; the host's tab still names that path, so the editor never falls
back to another open file. A pending line jump or focus for that path ends
there. The metadata poll treats a file deleted while open the same way: without
unsaved edits it shows the error, with unsaved edits it keeps them. It keeps
polling a failed file and loads it again once a missing file is back; a file
that exists but fails to read is never reloaded by the poll
(`openFilePollStep`). The poll identifies its baseline by the path on screen,
not by the path the server answers with: `/api/fs/stat` resolves symlinks, so a
file opened through a symlinked folder or as a symlink itself would otherwise
look like a new file on every poll and never reload after an external write
(`fileStatSnapshotForRequestedPath`). Pruning stale open paths
(`removeUnselectedOpenPath`) never removes the path on screen.

Saving the open file from the text editor never reloads it. The watch reports the save's own
write, and the check it starts skips a file with unsaved changes, so the save
records the written file's size and time before it marks the file saved; a
check that answers after that sees no change. Recording them afterwards in the
background saves one round trip but leaves a gap where a check compares the new
file with the old stat: above 200 KB the check compares only size and time, so
the file was read again and the editor remounted, lost focus and dropped the
keys typed meanwhile, on every autosave where the watch answered first.

A pending line jump (`pendingFileNavigationStep`) selects its file only until
that file has been on screen. If the user then switches tabs while it loads,
the jump leaves the other tab alone and runs when its file is selected again.
A read-only text file, one outside the workspace for example, opens in the
read-only code editor, because the selection effect resets the text mode after
the effect that switches read-only files to the view mode; the jump runs there.
If no editor is on screen the jump ends, so the waiting mask never hides a
loaded file.

Sidebar root/runtime changes remount the scoped tree. Its bounded module cache
provides continuity between mounts; request cancellation for collapsed paths
stops queued batches, while already-started reads may populate the same-scope
cache. Runtime changes and unmount invalidate those active reads.

The sidebar tree is virtualized (`@tanstack/react-virtual`): the expanded
folders flatten into one list of rows (`fileTreeRows.ts`, a folder's load error
right under it), and only rows in and near view are in the document. With every
row mounted, a large repository put thousands of elements under the context
panel, and opening the panel restyled all of them and added them to the
accessibility tree inside its animation. The dragged row and the row holding
focus stay mounted wherever they scroll, so a drag still ends and focus does
not fall to the page. Selecting a file scrolls its row into view through the
virtualizer once the row exists. Only mounted rows are in the tab order. Rows
keep an explicit height (the meta line height, the icon minimum and vertical
padding), so a font change re-measures them. Search results and the root
error are plain lists. Reopening still refreshes directory contents.

## Row look

The sidebar tree, `FilesView`'s own tree and the changes tree in `DiffView`
draw rows from `FileTreeRowParts.tsx`, so the three look the same: flat rows
indented 12px per level, one faint guide per ancestor level under its
chevron, a chevron instead of a folder icon, and the git state as a coloured
letter on the right. A blue dot before the letter marks a file open in a tab;
it no longer hides the file's git state. Change the look there, not per tree.
The JSON tree viewer (`components/ui/JsonTreeViewer.tsx`) takes the same
indent and guides and copies the chevron's look; keep the copy in step.

A name never truncates. The tree is as wide as its widest row and scrolls
sideways, and every row is that wide, so fills and marks span the scroll.
The git marks sit in an end lane (`FileTreeRowEnd`, `oc-file-tree-row-end`
in `index.css`) that sticks to the pane's end, fades the name out over 1rem
and redraws the row's rounded end in the row's colour, drop ring included.
Over the last 1rem of the sideways scroll the fade narrows away, so the
widest name shows whole at the end without a gap kept after every name. The hover menu is a
second lane of the same kind that takes no width and fades in over the end,
so a row reserves no room for it. Error rows stay as wide as the pane
(`100cqw` of the scroller) and held at its start. The non-virtual trees get
their width from CSS (`w-max`). The sidebar's virtual list cannot, because
only some rows are mounted: it remembers, by path, each row seen wider than
the list, takes the widest as its width, and forgets rows that leave the
tree. That keeps the sideways scroll when wide rows scroll out of view or
another folder opens.

### Why `FilesView`'s row menus share one tooltip

`FilesView`'s tree mounts every row and each row's menu button stays mounted,
so a tooltip per button would keep a root per file. `DelegatedTooltip`
(`ui/row-tooltip.tsx`) listens on the list and anchors one tooltip to the button
carrying `data-row-tooltip`. The sidebar tree keeps a tooltip per row because it
mounts only the rows in view.

### Why both file trees build their row menu from one component

The tree in the Files tab (`layout/sidebarFilesTree`) and the tree on mobile
(`view/FileRow.tsx`) mount rows differently, but a row's menu is the same list
of actions in the same order. Each tree used to build its own list, and they
drifted: mobile listed Copy relative path and the Files tab did not. Both now
render `FileTreeRowMenuItems`, which takes the item, separator and submenu
elements of the menu library the tree opened (a dropdown for the row's button,
a context menu for right-click), and the tree's own callbacks for rename,
delete and upload. The actions that need a desktop app decide inside it.

Each tree calls `useInitializeOpenInApps` when it mounts. It can be the only
thing in its window that lists installed apps, and a scan started by opening
the submenu would add items under the pointer.

### Why the end lane paints the row's colour under a mask

The fade has to cover the name with exactly the colour of the row behind it,
which is a translucent hover or selection fill over the pane. Fading the
fill and the pane colour as separate gradients darkened the middle of the
fade on a selected row. The lane paints the composed colour solid and a mask
fades it in as a whole.

### Why Reveal in Finder asks the server and not the app's own computer

Revealing opens the file manager on the machine that runs the server, so
`hooks/useFileReveal.ts` offers it only when that is also the computer the app
runs on: not a browser client, not a `/nodes/…` or `/spaces/…` location, and in
the desktop app neither an SSH-forwarded runtime nor a connection to another
machine. The server also reports whether it has a file manager
(`GET /api/fs/reveal`), as the project list already asks it: a server without one
would answer with an error, so the item stays hidden and its label names the
manager the server reports rather than the one the app's own system would use.

## Opening and closing a folder

All three trees open and close folders with the sessions sidebar's motion
(`lib/motion/rowDisclosure.ts`, 200ms ease-out): a folder's rows are revealed
above a boundary moving down from the folder row and fade in as it uncovers
them, and every row below slides with the boundary. `useFileTreeDisclosure`
wraps each tree's toggle. It works on the rows in the document, which carry
their path in `data-tree-disclosure-path` (a load error row carries its
folder's path plus `/`), so one hook serves nested lists, a flat list and the
virtual list. A folder whose children load after opening animates when they
arrive. Reduced motion, Collapse all, search and auto-expand do not animate.

### Why closing commits at once and draws copies

The tree's state closes the folder immediately, and inert clones of the closing
rows that were on screen fold away at their old place while the rows below
slide up. Holding the state open until the motion ended would leave the virtual
list without the rows that slide into view, which the virtualizer only mounts
for the closed layout. While the copies fold, the list keeps its old height, so
a list scrolled to its end does not jump.

### Why the sidebar tree pins rows while a folder opens

In the virtual tree, the rows on screen below an opening folder move past the
virtual range at once. `SidebarFilesTree` keeps them mounted
(`slidingRowPaths`) until the motion settles; without that the list under the
boundary was empty while it moved.

## Refreshing after file changes

The sidebar tree and the phone browser re-list folders when the agent changed
them, with no watcher and no timer: an idle client sends nothing. OpenCode 2.x
has no file events (`filesystem.changed` covers the repository HEAD only), so
`lib/fileTreeChanges.ts` derives changes from what the event stream already
carries, fed from `sync-context` and the revert actions, and takes the app's own
changes from the open file's menu:

- a finished `write` or `patch` names its files, so only their parent folders
  change (`toolListingChanges` in `lib/opencode/tools.ts`; `edit` never
  creates a file and counts as no change);
- a finished `shell`, `execute`, MCP or plugin call could touch anything, so
  its session waits for the step's end: the step's snapshot `files` decide.
  An empty list costs nothing (read-only commands); a non-empty or missing
  list (snapshots off, not a Git repository, a failed step) is an unknown
  change. The snapshot skips Git-ignored files and untracked files over 2 MB;
- a finished user shell command, staging a revert and clearing one are
  unknown changes;
- a rename or delete confirmed from the open file's menu names its paths (old
  and new for a rename). The desktop `FilesView` has no tree of its own to
  refresh, so `useFileOperations` reports the change here and the sidebar tree
  re-lists the parent folder.

`useFileTreeChanges` collects changes for two seconds after the first one and
delivers them as one batch, so a surface re-lists at most once per two seconds
however fast the agent works; it holds the batch while the window is hidden.
A folder whose last listing had more than 1000 entries
(`AUTO_RELIST_MAX_ENTRIES`) is never re-listed for the agent's changes, because
each re-list resends the whole listing; the refresh button and expanding it still
read it, and so does the user's own rename or delete (`byUser`), which happens
once and must show. While a tree is hidden (a closed panel or tab, the phone drawer) it
holds the changes and delivers them when it shows again; the phone browser
keeps the listing if that reload fails. Reopening the sidebar tree re-lists
nothing else unless it stayed hidden for 30 seconds or more
(`RESUME_RELIST_AFTER_MS`); then, once the open animation settles, it re-lists
what an unknown change would, to catch edits no signal reported. A tree that
shows without a listing of its root (mounted while hidden, or its hidden-file
settings changed while closed) reads the root and its folders on screen then.
In the sidebar a listing on screen reloads
(forced, superseding an in-flight read); a loaded folder out of sight is only
forgotten so expanding it reads it again; a new folder re-lists its nearest
loaded ancestor. An unknown change re-lists the root and every expanded folder
on screen. Changes made outside the agent (an editor, a terminal) still need
the refresh button or a tree reopened after that 30-second close. VS Code has no file tree, so nothing
subscribes there. `FilesView` shows its own tree only in the mobile layout and
keeps an 8-second poll there while the tree is on screen; an open file covers
the tree, and the poll stops.

### Why reopening holds changes instead of re-listing everything

Reopening the sidebar tree used to forget every listing and read the root and
every expanded folder on screen again. The folders of open files are expanded,
so that is often dozens of requests on each open of the panel, answered while
the panel animates, and it skipped the 1000-entry rule. Held changes keep the
tree right for everything a signal reports; the re-list after a 30-second close
covers the rest without costing anything on a quick toggle.

### Why only folders on screen are listed

A folder stays in `expandedPaths` when its parent collapses, so reopening the
parent restores the subtree. The stored list therefore grows with every folder
ever opened in that root. Mounting the tree, refreshing and
the `FilesView` poll list only `expandedFoldersOnScreen`: expanded folders whose
every ancestor is expanded too, parents first. Listing every stored folder made
opening the tab send a request per folder ever opened, in batches of three,
before the folders on screen were read; a folder out of sight is read when its
parent opens.

Refresh forgets every loaded folder before reading the ones on screen, so a
folder out of sight is read again when it shows. A forgotten folder still keeps
its old listing in `childrenByDir`, and a file change inside it counts against
that folder: it stays forgotten, and the change never climbs to a loaded
ancestor on screen and re-lists it. In `FilesView` an expansion change reads
(unforced) every folder on screen that has no listing yet, so a remembered child
of a parent that just opened appears at once instead of on the next poll.

## Artifact previews

`previews/` holds what the viewer shows instead of text: `ImageArtifact`
(natural dimensions; fit, which never upscales, or a zoom from 10% to 1600%
through −/+ steps, Ctrl/⌘ + wheel or trackpad pinch, Safari gesture events,
a two-finger touch pinch, and double-click between fit and 1:1, anchored at
the pointer; a zoomed image larger than the viewer pans by mouse drag;
`imageZoom.ts` holds the scale math; round arrows fixed to the viewer's
edges, and the arrow keys while the image is at fit, show the previous and
next image of the same folder, see below),
`PdfArtifact` (a frame where the runtime has a PDF viewer; elsewhere pages
drawn by pdf.js at fit width, zoomed by −, percentage, + and Fit controls,
Ctrl/⌘ + wheel or a two-finger pinch, see below), `MediaArtifact` (native audio/video
element, duration and dimensions once metadata loads, a stated failure when
the runtime cannot decode the codec), `FontArtifact` (a specimen under a
throwaway `FontFace` family removed when the tab closes), `TableArtifact`
(CSV/TSV through `delimitedText.ts`, the separator read from the file's first
records rather than its extension, see below; capped rows stated in the meta line),
`OfficeArtifact` (docx, xlsx, pptx, odt, ods, odp, read-only, see below),
and `BinaryArtifact` (name, type, size, download, and the desktop's open in
the default app; never a decode attempt). `view/useArtifactPreview`
is the single switch the viewer uses.

A file that cannot be shown fills the pane with `ContentState`
(`components/ui/content-state.tsx`): icon, title, one sentence, actions. A
failed read names the file, adds the server's reason when there is one, and
offers Retry (`reloadSelectedFile`, the same reload a content invalidation
runs); the binary, media and font states use it too. `ContentLoadingState`
shows the spinner only after 200 ms, so switching between quick files does not
flash it. `ImageArtifact` keeps the loading state until the image decodes
(an empty `src` is a fetch still running) and shows its own failure with Retry
and download for data the browser cannot decode. A failed image fetch marks
the file failed (`failedFilePath`) like a text read and keeps the loaded path:
clearing it made the selection effect load the file again, which wiped the
error without fetching the image.

Opening a file from the sidebar tree, the command palette or a diff runs
`validateContextFileOpen` first. A file over `MAX_OPEN_FILE_BYTES` or
`MAX_OPEN_FILE_LINES`, or one that cannot be read, never opens;
`toastContextFileOpenFailure` names it and adds the limit and its size, or the
server's reason. SVG, Mermaid (`.mmd`) and delimited files are text
with an artifact view: each has a per-path preview/source toggle, and opens
in preview regardless of the text-first setting because an agent-produced
artifact is opened to be looked at.

Stepping through a folder's images: `FilesView` reads the shown image's folder
with the tree's hidden and gitignored settings for every image shown, so
files added or removed meanwhile count, and keeps the last listing's arrows
on screen while it reads; an image the listing leaves out gets no arrows.
`imageNeighbors.ts` picks the images before and after it in the tree's order,
wrapping at the ends. SVG counts, since it opens in the image preview. A step
opens the neighbour the way a single click in the tree does (`openContextFile`
with `preview`): on desktop one preview tab follows the steps while the tab
the user started from stays; on the phone the Files surface shows the
neighbour in place and Back still leads to the folder being browsed. A folder
that cannot be read shows no arrows.

### Why images remount by source and not reset in an effect

A data-URL SVG can report its dimensions before React flushes a reset effect;
the effect would then erase the dimensions just loaded. A source-keyed viewer
keeps measurements and zoom with their image, and retrying the same URL remounts
the image element so the browser requests it again.

### Image gesture invariants

- Zoom flushes its render before another wheel or pinch event measures the
  image, so the next anchor uses current geometry. Wheel deltas are capped
  because one mouse-wheel notch is much larger than a trackpad pinch delta.
- Touch pinches suppress simultaneous iOS gesture events. Safari trackpad
  gestures still work when no finger touches the screen, so a pinch zooms once.
- When a pinch ends with one finger still down, `touchPan.ts` scrolls the image
  for that finger if the browser does not; see "Why the finger that stays down
  after a pinch can scroll by script" in the PDF section.
- The decoding image stays mounted but invisible so it can load and report its
  dimensions. The outer viewer stays measurable after failure so keyboard
  visibility checks continue to work.

The arrow keys are heard on the document: while the focus is in the panel
that holds the viewer, and not in a text field or a control that moves with
the arrow keys (a tab strip, a menu, a list), or on the page itself after a
click in that panel. With the focus on the page the browser scrolls whatever
was clicked last, so a key after a click into a wide code block in the chat
still scrolls that block. A click
in the tree leaves the focus on the row, and the viewer unmounts while the
next image loads, which drops the focus to the page; a listener on the viewer
alone missed both. A viewer that is laid out nowhere, behind another tab of
the panel, ignores the keys, and the first viewer to handle a key marks it
handled, so a second viewer on the page cannot step on the same key.

An image's meta bar has a fullscreen toggle everywhere but the phone layout
(`useFileImageFullscreen`; the tablet layout keeps it). It opens
`renderFileImageFullscreen`, a full-size shared `Dialog` over the whole window
that renders the same `ImageArtifact` through `renderImageArtifact`: the same
`src`, neighbours and gestures, starting at fit. The arrow-key scope is the
context panel or the overlay (`data-image-fullscreen`), whichever holds the
viewer, and the overlay's viewer listens on the overlay itself: Base UI's
popup stops arrow keys from bubbling on to the document. Other dialogs, such
as the phone's workspace drawer, keep the document listener. A step from the
overlay opens the neighbour in the panel as the docked arrows do, and the
overlay follows the selection. While the next image loads, or when its read
fails, the overlay keeps a bar with the name and the exit button, so it can be
left without a keyboard. It closes when the panel is hidden (on a tablet, when
the workspace drawer closes or switches to another tab: `MobileFilesSurface`
passes the drawer's visibility down, because the drawer keeps Files mounted
behind other tabs) or the selection
is a file other than an image; an SVG shown as source stays (shown as an image,
with its folder's arrows, since the image navigation keeps listing neighbors
while the overlay is open), and a step that briefly leaves no file selected does
not close it. Escape and the exit button
close it everywhere. In the desktop app Ctrl/⌘+W closes the overlay first and
leaves the file tab open, as it does the Settings window; Electron's menu sends
that chord as the close-tab event, while in a browser the chord belongs to the
browser. Its bar is the header's height and padded by
`--oc-titlebar-start-inset` and `--oc-titlebar-end-inset` (published by
`Header`), so the window controls the OS draws over the page (macOS traffic
lights, an installed web app's window controls overlay) never cover its
buttons. The desktop app's Windows controls are different: the page draws them
in the header, and the overlay covers them like any modal, as the Settings
window does; the exit button stays reachable and the controls work again once
the overlay closes. It carries the
header's `header-safe-area` class too, so on an iPad its buttons sit below the
status bar as the header's do. In the mobile app it ends where the shell's top bar
ends, at any text size. The dialog portals out of the mobile shell, so
it carries `oc-side-safe-area` itself: the background stays full bleed and the
bar and arrows keep clear of a side cutout. Its `DialogContent` is `fullWindow`,
so in an installed app window 768 px wide or narrower it still fills the window
with square corners. On close the
focus goes to the docked toggle, which a step may have remounted, so the docked
arrows keep working.

### Why a dialog over the window and not the panel's fullscreen

The panel `<aside>` clips and isolates its content, so nothing inside it can
cover the window. The shared dialog brings the focus trap, Escape, focus return
and `oc-dialog-open`, which turns off the title bar's drag regions under it;
the composer's key and paste redirect and the chat arrow navigation already
skip `[role="dialog"]`. The overlay therefore sets no global flag such as
`isImagePreviewOpen`: a flag every automatic close must clear can stick, and a
stuck one silently stops typing from reaching the composer.

### Why the overlay shares the docked `src` and does not fetch again

Both viewers render inside `FilesView`, which owns the object URL and revokes
it when the selection changes, so the overlay lives no longer than its URL. A
second fetch would double the bytes and need its own revoke.

Non-text artifacts the browser must own (PDF, audio, video, fonts) are loaded
through `getRuntimeUrlResolver().authenticatedAsset('/api/fs/raw', …)` with
the scoped URL token; the server streams byte ranges so playback can seek.
Images keep the object-URL/data-URL path.

On Capacitor with active proxy headers, in the Android app connected to a
plain-http server, and on any runtime in relay mode, `useRawAssetUrl` reads
PDF, audio, video and fonts through `runtimeFetch` into an object URL: the
browser cannot attach those headers to a URL it loads, the Android WebView
blocks an `http:` media address from its `https://localhost` page as mixed
content, and such a URL never enters the relay tunnel. The same test
(`runtimeAssetsNeedFetch`) sends chat images and videos through `runtimeFetch`. Reads retain at
most the existing 10 MiB file-open limit and have a 30-second deadline. The
chat video player passes a larger `maxBytes`, and the deadline grows with it. A
file, revision or runtime change aborts the old read and revokes its URL;
unmount does the same. An oversized audio or video file shows the limit
and a Download action. `tooLarge` belongs to the current request and clears
on a new selection. Other failures show the existing error without falling
back to an unauthenticated browser URL. Playback seeks within the downloaded
file and needs no URL-token renewal. Other runtimes keep streamed byte ranges.

`useRawAssetUrl` makes that URL once per file, revision and runtime and holds
it across token rotations and language changes: a PDF stays on its page,
a player keeps playing, a font stays registered. The server
checks the token when a request starts, so a held URL keeps working for the
document it already loads. A player asks for more ranges later, and one asked
for after the token expired gets a 401; `MediaArtifact` then asks `renew` for
a URL with a fresh token and resumes at the same position, speed and play
state. One
renewal per ten seconds; a renewal that returns the same URL, or fails, shows
"cannot be played". A file changed on disk bumps the revision, which gives the
preview a new URL and loads the new bytes. Changing the file path or media
source resets the player, including failures and pending retries. Rotating
only the URL token keeps the same player so it can resume.

### Why proxy-protected mobile previews buffer the file

Browser media elements cannot attach proxy headers, and a scoped URL token
only authenticates to OpenChamber. Reading through the shared HTTP transport
keeps proxy credentials out of URLs and preserves redirect refusal. The
existing file-open limit bounds retained bytes, at the cost of waiting for
the file to finish downloading before playback starts.

### Why the Android app fetches media only from a plain-http server

`android.allowMixedContent` lets `fetch` and WebSockets reach a LAN server
over `http:`, but the WebView still blocks an image or audio/video address
there from the `https://localhost` page. The test asks exactly that: an
`https:` page and an `http:` runtime base. Fetching on every Capacitor runtime
would also buffer media for the iOS app (`capacitor://` page) and for `https`
servers, where the WebView loads the address itself and playback streams
byte ranges past the 10 MiB file-open limit.

### Why the URL is held and not rebuilt with every new token

A rebuilt URL is a new document: the iframe navigates and the media element
reloads, which put PDFs back on page 1 and stopped playback each time the
token rotated, about every 45 seconds. A longer token or a per-file grant
like the HTML preview's would also keep late ranges authorized, but would
widen what a URL in the page can open. A PDF and a font load their bytes when
they open, so only media asks for ranges late, and the renewal covers it
without changing any server check. A PDF still downloading when its token
expires, a very large file over a slow link, is the case this leaves open.

### Why PDFs keep the frame where they can, and pdf.js only where they cannot

A PDF opens in a frame, and the runtime's own viewer draws it, with its zoom,
search and print. The Android WebView and Android Chrome have no viewer and
painted an empty frame (#5823). They report `navigator.pdfViewerEnabled ===
false`. WebKit on iPhone and iPad reports a viewer, but a PDF in a frame shows
its first page and does not scroll to the next (#8833), so the flag cannot be
trusted there. In both cases, and only there, `PdfArtifact` draws the pages with pdf.js:
pages at the pane width and the device pixel ratio, scrolled down, each page
painted while it is within a screen of view and cleared once it leaves, so a
long document holds a few canvases. pdf.js everywhere would have replaced
working viewers with a poorer one. It is the legacy build, which carries
polyfills that WebViews a few versions behind need, and the module and its
worker are bundled assets imported on first use, never fetched from a CDN, so
offline use and the VS Code CSP hold and nothing loads until a PDF opens there.
It reads the file in one GET, because a Range request needs a CORS header the
server does not allow to the Android app. Pages zoom through the −,
percentage, + and Fit controls, Ctrl/⌘ + wheel and a two-finger pinch. Fit is
the floor and the steps run to six times fit, raised to the page's actual width
when that is further, so the percentage chip can always reach it; when the pane
widens enough that the ceiling drops below the current zoom, the shown zoom is
clamped to it so + cannot shrink the page. Zoom updates the page box before the
next wheel or pinch event measures the width, and the point under the pointer
or fingers stays put: the page under it is found from the rounded page heights
the stack lays out, and the scroller moves by screen-space deltas. The page
keeps its last bitmap stretched over the new box until the render for the
settled width lands, so a gesture never blanks it. A button step or a wheel
notch is settled at once and repaints at the new width. A pinch is settled when
the fingers lift: while two fingers are down the pages keep the bitmap drawn at
the width the pinch started from, and each near page redraws once at the width
the pinch ends on. The canvas is capped at eight million device pixels or 8192
pixels on the long side, so a deep zoom, or fit on a wide high-density pane,
stretches a smaller bitmap instead of allocating one the WebView refuses. The
percentage and actual size use 96 CSS pixels per inch, the unit a PDF viewer's
100% uses; because every page is drawn at one width the percentage follows the
first page. `hooks/usePdfZoom.ts` holds the zoom state and the wheel and touch
gestures. `previews/touchPan.ts` scrolls the pages for the finger that stays
down after a pinch when the browser does not, and the image viewer uses it too.
PDFs that need pdf.js's CMap,
standard font or wasm data (CJK text without embedded fonts, JPEG 2000 images)
may lose that text or image.

### Why a pinch draws the pages once, when the fingers lift

Every move of a pinch that changes the distance between the fingers changes the
page width. Drawing each near page at every width restarted its pdf.js render
on every move, and all but the last of those draws served a width the next move
replaced. On the Android 17 emulator, with WebView 145, an 8-page PDF and a
20-move pinch at about 7 moves per second, that was 40 to 45 render starts and
185 to 244 million canvas pixels, with the canvas size written 290 to 322
times. Those pinches had 6 to 16 long tasks and 7 to 17 frames over 50 ms.

`usePdfZoom` publishes `rasterWidth` next to `pageWidth`. While two fingers are
down it holds the width the pinch started from, `PdfPageCanvas` draws at it, and
the box follows the fingers. The hold ends when a finger lifts, a third finger
lands, the touch is cancelled or the view unmounts, and each near page then
draws once at the width the pinch ended on. A page that comes near during the
pinch draws once at the held width, so it is not left blank. A button step and a
wheel notch hold nothing and still repaint per step. A timer that waits for the
fingers to pause would draw in every pause and hold the sharp page back after
the lift, so the hold ends on the touch events. A finger that started outside
the page list, on the toolbar, can lift without the list hearing of it, so a
move that shows any other number of fingers than two ends the hold as well.

With the hold, the same pinches started 0 or 1 renders and wrote the canvas
size 16 to 18 times. A pinch-out had at most one long task, 60 ms, and no pinch
had more than 3 frames over 50 ms. After the lift, 2 or 3 draws totalling 4 to
16 million pixels made the text sharp within 131 ms; six of twelve pinch-outs
had one long task of 52 to 70 ms in that time.

### Why the finger that stays down after a pinch can scroll by script

On Android WebView 145 the finger that stays down when the other lifts does not
always scroll the viewer, and the same gesture on the same build gives both
outcomes. In 12 interleaved runs of the unchanged build, each on a freshly
loaded page and each after a pinch whose centre stayed put, the viewer scrolled
0 px in 6 runs and 195 to 204 px natively in the other 6. The 0 px runs were 5
of 8 for the PDF pages and 1 of 4 for the image viewer. Across both builds, 21 of
the 50 runs on a page loaded 5 to 10 seconds earlier left the finger dead: 6 of
12 on the unchanged build, and 15 of 38 on the changed build, where the hand-off
scrolled the viewer. Three repeats of the gesture on one page load gave the same
outcome in each of 4 app processes, a page reload cleared the dead state in 5 of
5 dead app processes, and a page loaded 18 to 20 minutes earlier scrolled
natively in 16 of 16 runs. What decides the outcome was not found: the page
content, the port, the origin and the bundle did not. A plain scroller with no
handlers scrolled 0 px as well in 5 of 5 runs after a pinch whose centre stayed
put, so the dead finger can happen with no `preventDefault` call involved.

After a pinch whose centre drifted, the unchanged build scrolled the PDF pages
natively in 3 of 3 runs and the plain scroller natively in 2 of 2, and it
scrolled the image viewer 0 px in 3 of 3. Removing the image viewer's pinch
`preventDefault` call, and then its scroll offset writes as well, left that
finger at 0 px, so neither explains what the image viewer adds. The `touchmove`
events of that finger reach the page with the right coordinates in every case. A
finger that lands after the pinch ends scrolled the PDF pages 127 to 142 px
natively in 13 of 13 runs of the unchanged build. With the other finger down on
the toolbar, the unchanged build scrolled the viewer 0 px in 14 of 14 runs. Real
devices and other engines were not measured.

`touchPan.ts` scrolls for a finger the browser leaves dead and does nothing when
the browser scrolls. Scripting every finger that stays down would replace a
scroll the browser already does. A hand-off starts when a pinch ends with one
finger down: on that `touchend`, or on the first one-finger `touchmove` when the
pinch began while the other finger was already down on the toolbar, outside the
viewer. The scroller receives the start of such a pinch, because a touch event
lists every finger on the screen, and never receives that finger's `touchend`.
When the finger on the viewer lands first and the second lands on the toolbar,
no two-finger `touchstart` reaches the viewer and no scripted pinch begins, as
before the change. A hand-off records the finger and the scroller's offsets,
then waits for the second move and for 16 CSS pixels of travel from its start,
which gives the browser the chance to start scrolling. A scroll the browser
starts shows in the offsets and ends the hand-off. Otherwise the hand-off
scrolls the viewer by the whole distance since its start, then by each move one
to one, and calls `preventDefault` when the event can be cancelled. These moves
are often not cancelable, so the scroll does not wait for that.

The hand-off covers one drag. It ends when another finger lands and when the
scroller's offsets differ from the ones it last saw. A difference means the
browser scrolled the viewer, and scrolling it again would double the movement.
At a scroll limit the offsets do not change, so a finger that drags against the
limit and then reverses while the browser scrolls for it moves the viewer twice
for that one move; the hand-off ends once the browser's scroll shows in the
offsets. A drag that follows no pinch is never touched. The scripted scroll has
no momentum after the lift. `scrollLeft` grows toward the physical right in
left-to-right and right-to-left layouts alike, so subtracting the finger's
travel follows the finger in both.

On the Android 17 emulator, with WebView 145, the finger that stayed down
travelled 70 px sideways and 220 px up after a pinch whose centre stayed put.
When the browser left it dead, the hand-off scrolled the PDF pages 220 px
vertically and 70 px horizontally, and the image viewer 195 to 203 px and 70 px,
where the end of the image stopped the vertical travel. When the browser
scrolled, the hand-off stood down and the PDF pages moved 204 px and 70 px. When
the other finger started on the toolbar, the finger travelled 200 px up and 70 px
sideways and the hand-off scrolled both viewers 171 to 187 px and 60 to 66 px in
14 of 14 runs, because it began at the first one-finger move and the travel
before that move did not scroll. After a pinch whose centre drifted, the PDF
pages scrolled 220 px natively and the hand-off stood down, and the image
viewer, which scrolled 0 px before the change, scrolled 220 px and 70 px. In 12
interleaved runs of the changed build the finger scrolled the viewer every time:
by the hand-off in 3 runs, where the browser left it dead, and by the browser in
9, with the hand-off standing down. In 107 runs of the changed build, none left
the finger at 0 px.

### Why a changed PDF keeps its place

A built-in PDF frame keeps its page inside its own document and the page
around it can neither read nor set that state; loading a new address resets the
frame to page 1. When the PDF on disk changes, `useFileAssets` holds the
requested revision at the loaded one. The reload notice sits outside the
frame so its search and print controls stay reachable. Reload and reopening
both request the latest revision and start at page 1. If a previously seen
file disappears while it is being replaced, the frame stays mounted and its
return counts as a change even when the metadata matches. A failed asset
request releases the hold so Retry requests the latest revision.

The pdf.js preview refreshes automatically and restores scroll after the new
page sizes and fit width are known. The browser clamps the restored offset to
the new bounds once so later zoom and resize can move it normally. Scroll and
zoom survive a close and reopen in memory only when the runtime, project root
and file path identify the same file.

### Why table, data and office previews load on first use

`TableArtifact`, `DataFileArtifact` and `OfficeArtifact` are `React.lazy` in
`view/LazyFileArtifacts`, each under its own error boundary keyed by the file, and the
export reads `delimitedText.ts` with a dynamic import. Imported statically,
their modules sat in a chunk `FilesView` loaded with itself, so a single
missing file (Windows Defender quarantined that chunk in 2.7.0, #6630) failed
the whole `FilesView` import and the app-wide boundary replaced the window
with "Something went wrong". Now such a failure shows "Preview unavailable" in
that file's pane, and the tree, the text editor and other previews keep
working. The artifacts use plain `React.lazy` here, not `lazyWithChunkRecovery`:
that helper renders a missing view as nothing, and this pane has its own
"Preview unavailable" message for it. `React.lazy` keeps a failed import, so these previews
stay unavailable until the window reloads; on the web that includes a tab left
open across a server update, which needs the reload anyway. Swapping in a
fresh `React.lazy` when the import fails made React retry at once and spin in
the loading state while the file was missing. The VS Code webview inlines
dynamic imports, so there nothing changes.

### Office documents

`OfficeArtifact` reads the file's bytes through `runtimeFetch`, so it works on
every runtime that can read the file, relay and phones included, and loads its
renderers on first use (`officeDocument.ts`). An extension's binary editor that
matches the file still comes first. `docx` goes through docx-preview, `pptx`
through @jvmr/pptx-to-html, `xlsx` and `ods` through `readWorkbook`
(`sync/document-attachments.ts`) into the same grid CSV uses, with column
letters, the sheet's own row numbers and a sheet picker. `odt` and `odp` show
the text and images the chat attachment reader extracts, without their layout.
`doc`, `xls` and `ppt` have no renderer and stay `BinaryArtifact`. So does a
document over `MAX_OFFICE_PREVIEW_BYTES`, and one that cannot be parsed, such as
a damaged or password-protected file, with a sentence saying so. A failed read
offers Retry instead, because the file itself may be fine.

A document is somebody else's content, and the renderers turn its text and link
targets into HTML. `officeFrameDocument` is what keeps that contained, and
these must stay true: the page runs in a frame whose `sandbox` has no
`allow-same-origin`; its CSP allows no network, only `data:` images and fonts
and one script by nonce; `cleanDocumentHtml` removes scripts, handlers, active
elements and every URL outside the file, so a link in a preview is not clickable
and shows its target on hover. Macros never run. A workbook's cells go through
React as text and need none of this.

`xl/styles.xml` decides how a number reads for dates, times, elapsed hours,
percents and decimals. Currency symbols and digit grouping stay out, and a
format the reader does not apply, such as scientific notation, keeps the stored
number instead of rounding it. Charts in a workbook are not drawn.

### Tables: sorting, widths and editing

`TableGrid` is one grid for CSV, TSV, XLSX and ODS. Sorting changes the view
only and stays put while cells change, so a row never jumps out from under an
edit. A sheet's first row stays on top of a sort when it is all text. Column
widths and Markdown table widths live in `lib/columnWidthMemory.ts`, per browser
profile: a sheet is named by its file and sheet, a Markdown table by its file and
headings, so adding a table above it keeps the widths.

The active cell marks keyboard focus. Before a cell is chosen the grid draws its
own outline above the sticky header, which would otherwise cover it.

An empty last column takes what is left of a wide pane. Without it the browser
stretches every column past its width, and a drag starts from a width the column
does not hold, so its edge jumps away from the pointer.

A CSV edit replaces its fields in the text (`setDelimitedFields`, with the same
separator `resolveDelimiter` gave the table) and goes through
the editor's draft, so it saves and guards like typing. CSV undo and redo
(`tableHistory.ts`) take back only the user's own edits, and these must stay
true:

- A change on disk reaches the open table as new text with the history kept.
  The next undo leaves that change in place: while the text is still what the
  step left, the step's saved text comes back as is, and otherwise the step is
  made again on the newer text, cell by cell or row by row.
- A cell that someone else changed since the step keeps their value, and so
  does every cell of a row whose other cells changed: rows have no identity of
  their own, so a row that moved on disk would otherwise take another row's
  value. A row or column that no longer matches what the step removed or added
  stays. A deleted column comes back only while nothing changed since, because
  its values could land on rows that moved. A deleted row comes back at its old
  index, which adds data and never overwrites it. A step with nothing left to
  undo is dropped and the next one runs.
- Many cells of one edit are one step, written in one pass over the text
  (`setDelimitedFields`), so a large paste or clear, and its undo after a change
  on disk, costs about one read of the file. When the new rows come after the
  file's own rows and in row order, and the file does not end inside an open
  quote, the text comes out as if the cells were written one at a time: a field
  past a row's end gets the separators before it, a row skipped past the file's
  end is a line of one separator, and an empty first field of a new row is a
  blank line, which is no record. The cells of a row come in column order. Rows
  past the end are written in row order, because an undo after a change on disk
  can list them in the order of a sorted view.

A workbook edit goes
through `workbook/WorkbookSession`, and these must stay true:

- A write changes only the cells it names. The archive keeps every other entry;
  a cell keeps its style. `xlsxDocument` and `odsDocument` patch the XML and never
  rebuild a part from the model.
- Nothing reaches the disk unread: `prove` reopens the new bytes and compares
  each changed cell. A mismatch returns the session to the last good bytes.
- Before a write the file is read again. When it differs from what this view
  loaded, the edit is dropped with a toast and the view reloads: the newer file
  wins, because the agent is the usual other writer.
- Cells the file's structure forbids stay read-only: parts of merged areas and
  array formulas, table headings, protected sheets.
- XLSX writes drop `calcChain.xml` and set `fullCalcOnLoad`: a chain naming a cell
  that lost its formula makes Excel offer a repair.

A selection is a rectangle of the sorted view, and its summary is the numbers
in it. While there is one, the line above the grid says what is selected instead
of the table's size, so the two are never read as one. A Comment bubble appears
over it, as it does over text; the toolbar's comment stays for the whole file. A
comment on a selection, or on text selected inside a document's frame, attaches
to the composer through `QuoteCommentMenu` as a `file-quote` naming the place
(sheet and range, slide or page) and never sends. A press anywhere else closes
it, as it does the comment field over text. The frame reports its selection
by message, because a selection cannot cross the frame's edge.

Cells changed from outside stay marked until selected (`cellTraces.ts`). The
marks live for the app's lifetime and outside the components, since a change on
disk remounts the preview; the user's own edits move the baseline and mark nothing.

Search and value filters narrow the view the same way sorting does, and the file
stays as it is. A value filter keeps the values it hides, not the ones it shows,
because a column can hold more values than the menu lists. Pinned rows stay
outside the filter and render in the `thead`, so the virtualizer counts body rows
only: `viewRows` indexes the whole view, `bodyRows` what scrolls. Frozen columns
and filters live in the view and are not saved.

Rows and columns as a whole change through `TableEditing.structure`, one undo
step each:

- CSV shifts by byte offset (`shiftDelimitedRow`, `shiftDelimitedColumn`), so
  every field it does not touch keeps its quoting and line ending.
- A workbook lets the engine rewrite references in every sheet, then
  `WorkbookSession.restructure` patches the file and proves the whole of it.
  Defined names shift through `shiftSheetReferences`, because the engine leaves
  them. Undo restores the earlier bytes, not the inverse change: a deleted row's
  cells exist nowhere else.
- `canRestructure` refuses what would be left behind: a sheet with tables,
  conditional formatting, data validation, drawings or `extLst`, a protected or
  partly locked sheet, and any array formula in the workbook, since its block
  cannot be rewritten cell by cell.
  An ODS document is refused whole when it holds named ranges, database ranges,
  validations, conditional formats, drawings, merged or matrix cells: those keep
  addresses in their own notation or span the lines that would move.

### Why the separator comes from the content and not the extension

A `.csv` file is not always comma-separated. Spreadsheets in locales that use a decimal comma export semicolon-separated files under the `.csv` extension, and a tab-separated file saved as `.csv` is just as common. Reading by extension alone turned those files into a single column, with every value on a line inside one cell.

`resolveDelimiter` (`previews/tableDelimiter.ts`) reads the first records with each candidate separator, comma, semicolon and tab, and compares only the candidates the file actually uses. Among those it prefers one whose split keeps quotes where RFC 4180 allows them (at the start of a field, closed before the next separator or line end), then the one that holds its column count over the most records it actually splits, then the one that gives the wider table, then the comma. The order matters in every direction: a semicolon export reads as one column under a comma, so the wider table wins that tie; a comma file whose values happen to contain semicolons reads as two ragged columns under a semicolon, so the steadier column count keeps the comma; and a comma file with a quoted header next to a semicolon-laden value would read as wider under the semicolon, but that split puts a quote in the middle of a field, so the comma wins. A separator that never appears does not compete, so a comma file with a missing trailing field is not handed to a semicolon that splits nothing. A file with no separator at all keeps the comma it would have had before, so nothing changes for a one-column file. The parser itself stays forgiving for files no candidate reads cleanly.

A `.tsv` path stays a hard hint for the tab and is not sniffed, because that extension names the separator itself. The separator belongs to the loaded file, not to the draft: `view/useTableDelimiter` reads it once per loaded source (the file revision, plus whether the path is `.tsv`) and hands the same value to the preview, the cell and row edits, and the XLSX export. An edit can write a field that reads differently under another separator (a semicolon file accepts an unquoted comma), so sniffing the draft would move the column boundaries mid-edit; a save and a rename or move of the open file keep the separator, a reload or another file reads it again. The sniffer lives apart from `delimitedText.ts` so the view hooks can hold it without importing the lazily loaded parser.

### Why CSV undo keeps changes and not just snapshots of the text

The table stays mounted when the file changes on disk, so the agent's edits
arrive in the middle of the user's history. An undo stack of whole-file texts put
back a copy from before the agent wrote, and autosave then wrote that over the
agent's change. Clearing the history on a change from disk would be safe but
would leave the user with no undo while an agent works on the file. So each step
keeps what it changed (cells with their old and new values, a row's text, a
column's fields) next to the texts before and after it. The saved text is still
used when nothing changed since, which keeps plain undo exact to the byte.

### Large tables

`documentHost.ts` holds everything that parses a table or workbook, behind one
typed call list (`documentProtocol.ts`). It runs in `document.worker.ts` and in
the app's thread only where no worker starts (VS Code, tests). A workbook of
100,000 rows takes seconds to read and each edit reads it back to prove the
write, so the app never does that itself: it holds the sheet's text for the grid
and small notes about its cells. These must stay true:

- Rows cross in chunks (`CHUNK_ROWS`), so receiving them never blocks a frame.
- An edit answers with the cells it changed (`CellPatch`) and, for every sheet,
  its row count and the last row with data its grid shows (`SheetRows`). A
  sheet is laid out again only when a changed cell falls outside the grid or on
  its spare edge. What was typed shows at once; the answer or a new layout
  replaces it.
- One worker lives for the app, because `cellTraces` does: unseen marks outlast a
  preview. A book past `MAX_TRACED_CELLS` keeps no marks, since they copy every cell.
- The grid draws only the columns near the view from `COLUMN_WINDOW_MIN` columns
  up. All `<col>`s stay and a spanning cell stands for what is not drawn, so widths
  stay exact. A frozen column and the one being edited are always drawn.
- Each spanning gap is split into cells of at most 1,000 columns. Browsers clamp larger `colspan` values, which would place the drawn cells in the wrong columns and make the far end unreachable.
- Reading a column's values for the filter menu takes every row, so it happens
  when the submenu mounts and never in render.

A text table past `MAX_OPEN_FILE_BYTES` opens read-only from its bytes, because
the editor could not hold it. `MAX_DATA_PREVIEW_BYTES` bounds data files; a phone
keeps the office limit. Past `DEFAULT_TABLE_ROW_CAP` rows the grid holds the first
ones, and a capped SQLite result sorts in the database (`onSort`) because the
grid does not hold the rows that would come first. Filters and search see only
the rows the grid holds.

### Why CSV change traces retain parsed rows

The parser produces immutable row arrays, which the trace keeps directly. Creating a map entry and coordinate string for every cell blocked the main thread for seconds on a wide sparse CSV. First loads and own edits adopt the rows without scanning them; outside changes compare values and field presence, so a missing field and a present empty field remain distinct. Workbook traces keep cell maps because their edits arrive as individual cell patches.

### Why long column gaps use several cells

HTML clamps `colspan` to 1,000. Splitting a larger virtual gap keeps the drawn cells at their logical columns, with the same widths as the column definitions. One large spanning cell would shift those cells toward the start and leave the far end of a wide table blank.

### Why grid widths are measured and not left to automatic layout

Only visible rows are mounted, so automatic layout would resize columns while
scrolling. Fixed layout uses an explicit table width to bound long values;
wide virtual tables use the virtualizer's pixel total because a `calc()` with
every column can exceed CSS limits and collapse the table to its drawn cells.

### Table editing invariants

- Virtual column measurements convert `ch` and `rem` to pixels and invalidate
  cached sizes when those units or column widths change. Otherwise gaps and
  drawn columns disagree about their positions.
- Selection changes acknowledge outside edits. A new change under an existing
  selection stays marked until the selection moves; filtering clears the
  selection and structural edits clear row-indexed state because those indexes
  refer to a different view afterward.
- A comment bubble follows visible selected cells and waits through a
  double-click into editing. An open comment field remains available when its
  cells scroll away, so typing is not discarded.
- A capped CSV has no spare editable row because that row would overwrite a
  record omitted from the preview. An empty loading draft does not replace the
  change-trace baseline.
- A paste writes past the grid's last row only when the file has no row after
  it. In a capped CSV, or a sheet whose last shown row comes before its last row
  with data, the lines past the grid are dropped, since they would land on rows
  the grid omits. A workbook paste decides this only when its turn in the queue
  comes, against the `SheetRows` of the last change, because an edit queued
  before it can add rows after the grid it was aimed at or, as an undo, free
  them. A row past the grid takes a pasted line only when it lies past the
  sheet's data or a paste in the same view added it after the grid was laid
  out, and only while the updated grid shows it or no data follows. Undo takes
  a paste's added rows back out of that set and Redo puts them back. So a row
  that held data, hidden from the grid or brought back by an Undo, is never
  overwritten, a second paste under a small sheet lands whole, and rows the cap
  leaves out are dropped.
- That check covers rows past the grid only. The copies an ODS repeat holds past the 1,000 it expands never enter the grid, and an edit drops the cells that land on them (*Workbook round-trip invariants*).

### Why workbook operations share a queue and not independent promises

Edits, undo and retries run in order, and the workbook closes only after the
queue drains, so an outstanding write cannot use a closed session. Changes
between renders use the latest view and draft; rejected writes reload the
authoritative sheet because the optimistic typed values are already visible.

### Workbook round-trip invariants

- Logical row and column counts end at the last cell with data, including gaps.
  Readers keep these counts independently of capped ODS repeat expansion and grid
  rows. Empty ODS padding does not extend them, and successful edits adopt the
  counts from the read-back document.
- An ODS repeat expands into at most 1,000 copies. The copies after those (`unreadRows`, listed in row order) stay out of the grid, its spare row included, and an edit drops the cells that land on them, because the view never read what they hold.
- Undo restores stored cell values directly. Re-parsing their display text
  could turn a text value such as `00123` into a number.
- SpreadsheetML parts normalize namespace prefixes on open, so reading and
  patching share one element spelling. Writes remove the optional dimension
  hint because a new cell can lie outside its stored bounds.
- Shared formulas expand into independent formulas before an affected edit or
  move. Their other cells borrow formula text and relative offsets that the
  change would otherwise invalidate.
- Formula inputs preserve text with an apostrophe. Calculation keeps full
  numeric precision without function-specific currency or date styling.
  ODF result text retains the previous decimal and percent presentation.
- A rejected formula batch discards its partially changed engine before the
  next edit. Read-back proof preserves every untouched cell while accepting an
  absent cached result for a formula computed only in memory.

### Why delimited text is scanned and not split into lines

Quoted fields can span lines, and streaming across the source avoids a second
large array of lines. Rows beyond the cap are counted without being retained,
so the preview can report the full size within its memory bound.

### Why workbook dimensions are separate from cells

ODS repeats can describe more populated rows and columns than the preview
materializes. The readers count their full extents while retaining the existing
caps; deriving totals from retained cells loses the omitted part. XLSX uses
populated cell coordinates because its optional dimension hint can be stale.

### Delimited-text invariants

- Parsing and byte-offset edits agree about blank records. A final newline
  ends the last record; a lone empty field is quoted when written so it
  survives as a row instead of disappearing as a blank line.
- Column edits apply from the end of the source, so changing one field leaves
  the earlier recorded byte offsets valid.
- The logical column total includes omitted records. The materialized width
  covers retained records only, so a wide omitted row cannot multiply padding
  allocations across every visible editable row.

### Data files, archives, notebooks

Each opens as a copy in memory, and nothing it does reaches the disk.

- `DataFileArtifact` shows SQLite through sql.js and Parquet through hyparquet, in
  the same grid. A query runs on the copy, so a write there changes nothing. A
  WAL database opens with its flags patched, and the meta line says when a
  non-empty `-wal` holds changes the copy lacks. It imports sql.js's browser
  build: the default one pulls `node:fs` into the bundle, which fails only in
  production.
- `ArchiveArtifact` lists a zip without unpacking it and inflates one entry on
  click, up to `MAX_ENTRY_BYTES`.
- `NotebookArtifact` shows cells and saved outputs and runs nothing. HTML output
  is the notebook's own content, so it stays in `officeFrameDocument`.

### Data and preview invariants

- SQLite reads retain big integers because converting an identifier past
  `2^53` to a JavaScript number would round it.
- PDF parsing and password errors identify an unreadable document. Transport
  and token failures remain read failures, so a valid file still offers Retry.
- A preview font uses a throwaway family scoped to its lifetime, so unrelated
  UI text cannot accidentally select the document's font.

### Why Bun archive operations use synchronous compression

Bun's browser-style Blob workers do not reliably run fflate's asynchronous
path. Archive reads and workbook packing use synchronous operations there;
other runtimes retain the asynchronous path.

### Why document parsing has a local transport fallback

Bun's test runtime has no worker bundler, and the VS Code webview cannot load
the document worker from its origin. Both use the same document host locally,
while browser runtimes keep parsing off the app's thread.

### Export

`documentExport.ts` turns Markdown into docx or a printable page, and a table into
xlsx. A file lands next to its source under the next free name and never replaces
one; the upload runs with `overwrite: false` so a stat that lied cannot change
that. A runtime without `uploadFile` downloads it instead. PDF is the system print
dialog on a hidden frame, so it is off on phones.

### Why IronCalc for formulas

HyperFormula covers more but is GPL, which an MIT app cannot ship. IronCalc is
MIT or Apache, runs inside the app, and its `wasm` file loads on first need:
a workbook with a formula missing its stored result (openpyxl writes them that
way), or the first edit of a workbook with formulas. A viewed workbook with
complete results never loads it. It reads only its own file format, so the
session feeds it cells, and it gives only formatted text, so formula cells carry
a scientific format that yields the 15 digits a spreadsheet stores.

A function it lacks shows an error where the file holds a good result. That
result stays, it is counted in the meta line, and the spreadsheet app recalculates
on open. Results are never written over from a failed calculation.

### Why these renderers

Sending the file to Office Online or Google's viewer would take its contents to
a third party, which [enterprise policy](../../../../../../.agents/skills/security-boundaries/references/enterprise.md) rules out. `@docmentis/udoc-viewer`
draws closest to the original, but its WASM engine is proprietary and needs
online authorization. SheetJS on npm is stuck on an old release with known
vulnerabilities, and the workbook reader already existed for chat attachments.
`pptx-preview` drew images and shape outlines better than @jvmr/pptx-to-html,
and lost on the rest: empty charts with a placeholder title in Chinese in the
same test, 441 KB gzipped against 47 KB, and no public source. The chosen one
draws an unknown shape as a rectangle.

### Why the page is built in the app and shown in a frame

Rendering inside the frame would keep the renderers themselves away from the
app, at the cost of sending them and the file over `postMessage`, and of a
parser and a bundle that run nowhere else. docx-preview builds into a document
with no browsing context, so nothing it creates loads or runs there, and only the
cleaned result enters the frame. The frame's one script scales paper down to a
narrow pane, down to 25%; with a host's CSP in the way the page scrolls sideways.

An HTML file's preview is untrusted content. `useHtmlPreviewUrl` asks the
server for a grant (`POST /api/fs/preview`) and loads the page from
`/api/fs/preview/<grant>/<path>`; the frame's `sandbox` has no
`allow-same-origin`, so the page runs as an opaque origin with no session and
cannot reach the app's API, DOM or terminal. Its neighbouring images, styles
and scripts load through the grant in the path. A page outside the workspace
asks for its grant with `allowOutsideWorkspace`, and the server scopes it to
the page's folder. VS Code renders `srcDoc` in the same sandbox. The server
side (read root, CORS, CSP) is described in
`packages/web/server/lib/fs/DOCUMENTATION.md`.

### Frame invariants

- The host opens only allowed document links after checking the message's
  source frame. The opaque-origin frame receives its parent's origin from the
  host because it cannot read it; originless hosts require the wildcard target
  while retaining the receiver's sender check.
- Embedded document styles escape closing style tags because those rules are
  untrusted text. The office iframe retains `color-scheme: normal` so its
  transparent background stays transparent under a dark app theme.

Adopting new content through `applyLoadedTextContent` bumps the file revision,
which asks for a new grant and reloads the frame, so a page changed on disk
shows up in an open preview. A save from the editor sets the content directly;
the preview gets it when the user switches back from the code.

On a relay connection, or in Capacitor with custom runtime headers (`runtimeAssetsNeedFetch()`), the browser cannot reach `/api/fs/preview/<grant>/<path>` directly with an iframe `src`. Instead `useHtmlPreviewUrl` still mints the grant and fetches the HTML and its relative styles, scripts, and media through `runtimeFetch` with `inline=1` using the shared `inlineRelayHtmlDocument` helper, inlining them as `data:` URLs for `<iframe srcDoc>`. The server enforces the grant's canonical `readRoot` for `inline=1` requests so files outside `readRoot` (such as `~/.config/openchamber` secrets) are refused with 403 and never inlined into script-readable `data:` URLs. Because the server still serves the root HTML through `/api/fs/preview/<grant>/<path>`, it injects `preview-bridge.js` and in-memory storage as usual.

### Why inline `srcDoc` over relay with `<base href>` and a fragment-scroll handler

Previously relay connections showed an "unavailable over the relay" placeholder because passing raw HTML into `srcDoc` lost neighbouring files and let relative URLs resolve against the app's own address. Inlining local subresources through the preview grant fixes neighbouring assets, and prepending `<base href="https://preview.invalid/...">` isolates every unresolved relative URL, form action, and dynamic script URL from the host app's address. Because `<base href>` makes clicks on `<a href="#section">` attempt to navigate away from `about:srcdoc`, the preview injects a small click handler that scrolls to the target element inside the frame. Missing subresources degrade in place instead of failing the whole page, unlike strict extension packages, and preview load errors stay inside the preview pane so the loaded source code remains accessible. Runtime `fetch('./...')` from page scripts still cannot cross the relay tunnel from an opaque `srcDoc` frame.

The preview toolbar has the browser panel's "Annotate page" toggle
(`useHtmlPreviewAnnotation`, a thin use of `components/browser/useFrameAnnotation.ts`,
which pages in the chat share) on web and desktop; phones and VS Code do not
show it. The server puts a bridge into every previewed HTML page, and
`lib/browser/previewFrameHost.ts` turns the frame into an `AnnotationHost`, so
`runAnnotationSession` runs the same overlay and the result attaches to the
composer through `useAnnotationAttach`, with an intro naming the file preview.
Before starting, the host probes the bridge; a page that never answers (it
navigated away, or its own CSP blocks inline scripts or `eval`) ends in the
"could not annotate" toast. The prompt names the file path: the preview URL
carries the grant, which is a credential and stays out of prompts. On desktop
the screenshot is the on-screen part of the frame's area of the window
(`visibleFrameArea`, `desktop_capture_page_rect`),
taken after the overlay has torn itself down; a browser cannot photograph a
frame, so on web the annotation goes without one. A reload or another file
ends a running session.

### Why storage in memory and not `allow-same-origin`

Without an origin, merely reading `localStorage`, `sessionStorage` or
`document.cookie` throws, and a page whose first script does so stays blank.
Every sandboxed page (this preview, VS Code's `srcDoc`, chat pages, shared
pages) gets a script ahead of its own that puts in-memory storage and an empty
cookie in place of what throws. The data lives until the page reloads. A UTF-16
page the server serves goes out unchanged, so it gets neither. Real
storage needs an origin, and on the app's origin the page could reach its API
and credentials.

### Why a bridge in the page and not a webview

The browser panel annotates through a `<webview>`, which the app can script
directly. Showing the preview in a webview on desktop would have reused that
as is, but left web without annotation and given the Files view two preview
engines. The bridge works the same in both, and gives the app no reach into
the page that the page's own scripts lack.

The Markdown preview uses `SimpleMarkdownRenderer allowRawHtml`, sharing
Streamdown processing with reference descriptions and comments. The policy in
`chat/markdown/streamdownPlugins.ts` enables raw parsing, a restricted rehype
sanitizer and Streamdown hardening. It permits document elements such as
`picture`/`source`, `img`, `a`, `details`, `sub`/`sup`, `kbd` and aligned blocks.
Author styles, application classes, handlers, forms and embeds are excluded.
Chat keeps raw HTML inert. Media components own safe image dimensions so an
HTML height or aspect ratio is not lost to Tailwind preflight.

A Markdown file's frontmatter shows above its body (`SimpleMarkdownRenderer
frontmatter="properties"`, also used by the plan view): a YAML mapping
becomes a key/value table, lists of scalars become chips, nested values show
as YAML; TOML (`+++`), invalid YAML and non-mapping YAML show as the block
was written. The skill editor hides it (`frontmatter="hide"`) because the
description has its own field there.

`useMarkdownLocalAssets` supplies the file path, workspace scope, file-open
callback and app color scheme before rendering. `MarkdownMediaContext`
resolves relative images and `srcset` candidates through the runtime against
the file's own directory, including files outside the workspace. React media
nodes receive the resulting object URLs; their owner revokes them when the
preview changes or unmounts. Relative links open through the supplied
`useUIStore.openContextFile` callback, shared by the context panel and mobile
files view. Fragment links find a heading within the Markdown root. A source's
`prefers-color-scheme` condition follows the app theme through its rendered
`media` prop. Content, file and runtime changes retire older asset results.
A document image keeps its box hidden until its object URL arrives, and one
that cannot be read or decoded is replaced by its name after a warning icon,
with "Image couldn't load" as the tooltip.

A document image is read once it comes within one height of the preview's
scroller of its visible part (`useNearMedia` with the nearest ancestor that
scrolls vertically as root; a table that scrolls sideways does not count). A `<picture>` is watched as a whole, since its sources have
no box, and a source whose `media` does not hold, the other theme's for one,
is read only once it does. The candidates of one `srcset` are all read when
their image is near.

### Why a document image waits until it is near the view

The preview read every image when it opened: a README with 100 screenshots of
2.8 MB read 280 MB and grew the browser by about 600 MB while two pictures
were on screen (#5320). The observer's root is the preview's scroller, because
a margin on the viewport is clipped by that scroller and an image would start
loading only once already visible. Read files stay until the preview closes:
releasing one far away would collapse its height and move the text being read.

The Markdown preview renders the file a block at a time (`windowed` on
`SimpleMarkdownRenderer`, `chat/markdown/markdownWindow.ts`): Streamdown
splits it into top-level blocks as it splits a streamed reply, and only the
blocks within a viewport of the visible part mount; the rest stand as empty
boxes of the height and edge margins they had when they left, or an estimate
from their source until first drawn. A file with footnotes or link
definitions is one block and renders whole. What reads the whole rendered
document mounts every block while it does: the find bar while it is open, a
heading link while it looks for its heading, and a selection that crosses a
block not mounted (select-all, a shift-click far away) until it collapses. A
selection keeps the blocks it reached mounted, so its ends stay in the DOM
while it autoscrolls, and a block whose disclosure the reader toggled, or
that plays a video, stays mounted. The remembered scroll place of a Markdown
preview is the block at the viewport's top and the offset into it
(`useFilePreviewScrollPosition`); that block stays mounted while it is
restored, held until two frames in a row find it in place, since the blocks
around it draw only after the jump.

### Why a Markdown preview is virtualized

Rendered whole, a 340 KB changelog (1,000 blocks, 220,000 px) cost 470 ms to
open, mostly the Markdown parse, and while the panel was resized it laid out
the whole document on every frame: 80 % of the main thread, and with an
accessibility client on 1.1 s of serialization and 96 dropped frames per
gesture. Skipping the layout of blocks off screen in CSS (`content-visibility`)
left the parse and the accessibility nodes, and changed spacing wherever a
block's children's margins collapse through it. Mounted a window at a time,
the changelog opens without a task over 10 ms, and a resize costs what it
costs with a short file. The blocks render as they do in a streamed reply,
pixel for pixel the same as the whole document.

The preview's Outline button (`MarkdownPreviewOutline`) lists the headings the
preview rendered (`readPreviewHeadings`: `h1` to `h6` inside
`[data-markdown-content]`) and scrolls to the heading element the reader
picked. Like the find bar, it holds every block mounted while it is open and
lets go when it closes, and it rescans when the rendered document changes. The
button exists for every Markdown file in every mode, so the row never changes
with the mode, and pressing it never changes the mode: in the source it opens
the editor's Symbols list, which lists a Markdown file's headings. The panel is
closed by default, closes when the preview goes away or another file opens,
and stores nothing.

### Why the outline reads the rendered headings

The outline could have parsed the file text and matched each entry to a heading
by position or title. A raw HTML `<h2>` renders as a heading that a text parser
does not list, inline formatting and image alt text read differently in the
text and in the DOM, and duplicate titles need counting, so a match could land
on the wrong heading or on none. Reading the rendered headings makes the list
the document as shown, and a pick scrolls the element itself. The price is that
a long document is mounted whole while the panel is open, which the find bar
already costs. Parsing the text and mounting blocks only on a pick is the
fallback if that mount time proves too slow on a very long file.

### Why document assets resolve before node updates

Media and link components own their resources and cleanup. Rewriting the
rendered Markdown's `src`, `srcset` or `media` attributes would compete with
React and could publish an old document's assets after a preview switch.

An agent can ask for a file to be shown (`file.open` on the managed
`openchamber` tool). The server broadcasts `openchamber:file-open-request`;
`ContextPanel` answers it with `openContextFile`, `MobileApp` additionally
opens the files drawer. VS Code has no shared file viewer and no managed
tool, so the event never reaches it.

On a phone the drawer covers the chat, so `MobileApp` opens it only for a request
from the session on screen, a subagent or `/btw` side chat under it, or no session
at all. Any other session gets a toast with "Open session", and the tap opens that
session and the file; a tablet with the side panel does the same. The path is not
staged before the tap, because `pendingFileFocusPath` is global and would send the
current session's drawer to the other session's file. A session in a folder still
waiting for the user's trust switches later or never, so that tap opens only the
session.

## Editor aids

The text editor's helpers live in `lib/codemirror/` and need no language
server; `FilesView` assembles them. What the syntax tree or git can answer
is shown, nothing that needs type information.

- **Git changes.** `gitChangeGutter` diffs the document against the file's git
  baseline after typing pauses. For a file inside the repository selected in
  Changes, the baseline and status come from that repository, even when the
  project root is not a repository. The file tab remains keyed to the project.
  A click on a bar opens that change in place:
  the changed lines are tinted, the baseline lines show under them, and
  Revert puts them back as an ordinary edit, so undo, autosave and the
  external-change guard treat it like typing. Escape or the close button
  hides it; a later diff keeps it open while the change still exists.
  Read-only files show no Revert.
- **Indent guides** draw one faint line per indent step on the lines in view,
  at multiples of the width the file itself uses (the most common step
  between lines), so a 4-space file does not get guides every 2 columns.
- **Sticky scope** (desktop) pins the first line of each function or class
  whose body fills the top of the editor, up to three, innermost kept.
- **Import links.** Cmd+click (Ctrl+click elsewhere) on a relative import path
  in JS/TS opens the file it names, trying the extensions a bundler tries;
  holding the key underlines the path. Elsewhere that click still adds a
  cursor.
- **JSON errors** (`.json`, `.jsonc`, `.geojson`) underline the first place the
  file stops parsing.

### Why import links stop at relative paths

`./` and `../` paths name a file; aliases (`@/lib/x`) and packages need the
project's resolver settings, and a jump that guesses was ruled out. Go to
definition for symbols needs a language server, which was ruled out as too
heavy; OpenCode's own LSP served the agent only and is not a source for it.

### Why JSON errors accept comments and trailing commas

tsconfig, VS Code settings and `opencode.json` allow them under a `.json`
name. Flagging them would be wrong far more often than missing a trailing
comma in a strict file, so the check blanks both before parsing, keeping
offsets, and reports only the first error: the parser's recovery after it is
noise. JSON5 and JSON Lines are not checked. The JSON tree view parses every
file the same way, so a tsconfig opens as a tree.

## Canvas editors

A "canvas" is an editor with its own document model instead of the text
editor: an extension's file editor (`contributes.fileEditors`, see
`packages/sdk/DOCUMENTATION.md`). It exposes `FileCanvasHandle`
(`fileCanvas.ts`); `getContent(purpose)` returns a `FileCanvasRead`: a
snapshot, `null` for nothing yet, or a failure message. A failure fails the
save or keeps the canvas open on a source toggle; it never falls
back to the stale text draft.

An extension editor claims a file when an active extension's pattern matches
its name (`useGuestFileEditor`, `lib/guests/file-editors.ts`), ahead of every
built-in preview: a text editor only text files, a binary editor
(`content: "binary"`) any file, images and PDFs included. `GuestFileEditor.tsx` mounts `PluginPane
surface="file"` with a per-mount channel (`lib/guests/file-editor-channel.ts`)
holding the draft at mount; the frame gets the file on `hello` / load, answers
snapshot requests within `GUEST_REQUEST_TIMEOUT_MS`, and reports changes. VS
Code keeps the extension catalog empty, so nothing matches there. The phone's
Files tab (`MobileFilesSurface` → `FilesView`) matches editors like the
desktop, with no manifest opt-in: a file editor owns the whole view, so it
needs none of the room a panel would.

The contract is one-directional content. The frame reads the file it was
handed at mount, so `FilesView` remounts it with a `key` of path plus
`canvasRemountNonce` whenever it must adopt content it did not author (a load,
an external write, a toggle back from the source view, a discard). Its own
save adopts content without a remount so the viewport is not reset. Exactly
one instance is mounted.

### Canvas handoff invariants

- A guest snapshot matches the editor's declared text or binary content kind.
  Accepting the other kind would write the document through the wrong save path.
- Office diffs compare content only, so layout-only changes are absent. Older
  servers can omit the original document versions; the document diff requires
  the version markers before treating payloads as whole files.

`isDirty` (draft differs from file) is not proof of a user edit. The context
panel keeps one FilesView that follows the selected path, so during a file
switch the draft and the file briefly belong to different files. React to real
edits through CodeMirror transactions (`isUserEvent('input' | 'delete' | 'undo'
| 'redo' | 'move')`). Autosave (`shouldScheduleFileAutosave`) writes only a
file whose read has finished and matches the selection: `fileLoading` is false
and `loadedFilePath` equals the selected path. A failed read never sets
`loadedFilePath`, so the empty draft it leaves is never autosaved over the file
(#746). Once that holds, an emptied draft autosaves like any other edit. A
refusal of every empty draft over a non-empty file was rejected: the load check
already covers the empty draft a bad read leaves, so that refusal only blocked
users who cleared a loaded file on purpose (#7414).

Canvas edits never enter the text draft. A separate `canvasDirty` flag feeds
the shared `isDirty`, so autosave, Cmd/Ctrl+S, the unsaved-changes prompt,
`saveDraft`, and the external-change guard all see canvas edits as text edits.
Key events inside the frame never reach the host, so Cmd/Ctrl+S arrives as the
frame's `file-save` and runs the same `saveNow` as the keybind. `saveDraft`
writes the canvas snapshot when the canvas is dirty and the text draft
otherwise, in the line endings the file was loaded with. It takes one snapshot
and marks its version saved after the write; `markSaved` clears the dirty flag
at once and the frame's answer to `file-saved` sets it again when edits landed
during the write. A canvas that went away with its extension clears the flag
instead of keeping autosave writing, and so does one whose editor unmounts:
its edits are gone with the frame, and a flag left behind would mark the next
file unsaved and write it back. The frame's `edited` notices hold
autosave's timer back until the canvas has been quiet for the full delay.

A canvas never mounts over a draft it cannot take (`shouldShowFileCanvas`): a
draft over `GUEST_FILE_EDITOR_CONTENT_MAX` stays in the source view, and a
frame that cannot read the file reports `file-unsupported`, which returns the
viewer to the source view and records that mode for the path.

A binary editor has no text draft. `GuestFileEditor` reads the file's bytes at
mount (`/api/fs/raw` through `runtimeFetch`, `loadCanvasBytes`) and loads the
frame once they are here; too many bytes or a failed read fall back to the
built-in view with a toast. Its snapshot is bytes, written with
`files.uploadFile(..., { overwrite: true })`, the same atomic temp-and-rename
write uploads use, with the stat baseline cleared so the poll does not take
the write for an external change. The binary guards (`isBinaryFile`,
`contentDetectedBinary`) that refuse text saves step aside only while a binary
editor owns the file (`binaryCanvasRef`). There is no source toggle. An
external change reloads the file and remounts the editor with the new bytes,
unless it has unsaved changes.

## Excalidraw drawings

`.excalidraw` and Obsidian `.excalidraw.md` files open in the Excalidraw
extension (`github.com/openchamber/openchamber-excalidraw`), offered on the
Integrations page (`components/sections/integrations/CatalogExtensionsSection.tsx`).
Without it, where the runtime loads extensions, the file shows its text under
a one-line notice whose Install button opens that card. `isExcalidrawFile`
matches both extensions, and `isMarkdownFile` excludes `.excalidraw.md` so an
Obsidian drawing never takes the markdown preview path; its source view is the
markdown document.

## Moving and renaming

Dropping a row of the sidebar tree on a folder moves the entry there
(`SidebarFilesTree`, drop rules in `components/layout/fileTreeMoveDrag.ts`).
It is the same native drag that attaches a file to the chat, so the drop
target decides what happens. A file row stands for the folder it is in and
the empty space below the tree for the root, as in VS Code. The entry's own
folder, the entry itself and a folder's own subfolders refuse the drop, and a
drop within the click slop of where the drag began stays a click (#2368).
Touch-only devices do not move: the tree scrolls under the finger. A dialog
asks first unless the user turned it off (`confirmFileTreeMove`, Settings >
General). The server refuses a name that already exists in the target and the
tree says so in a toast; nothing is replaced or renamed. VS Code has no file
tree, so nothing moves there.

A move and both rename dialogs (the sidebar tree and `FilesView`'s own tree)
go through `moveWorkspacePath`. It renames through the runtime and then
points the context panel file tabs and `useFilesViewTabsStore` (open, selected
and expanded paths) at the new path with `moveContextFilePaths`. A file tab's
id comes from its path, so the tab is rebuilt in place and stays active. The
two are kept under different folders in a draft waiting for a new space: the
tabs under the draft's folder, the tree's paths under the space it shows.

The open editor keeps unsaved edits through a move (`lib/filePathMoves.ts`).
While the rename request is in flight, `FilesView` refuses saves of paths
under the source, so autosave cannot recreate the file at its old path. When
the move commits, the editor notes it before the tabs move; once the selected
path becomes the new one, it adopts that path instead of re-reading the file,
which would replace the draft. Editors stay keyed by the path the file was
opened under, so the text editor, a canvas or a diagram is not remounted and
keeps its edits and undo history. The draft reset that normally follows a
change of the selected path is skipped for a moved file, and the open-file
poll does not report the old path as a deleted file while the move is in
flight or not yet adopted.

## Uploads

`useFileTreeUpload` owns uploads for every file browser: `FilesView`,
`SidebarFilesTree`, and the phone browser `MobileFilesSurface` (the mobile app
never shows `FilesView`'s tree; it only hosts `FilesView` as the editor). Files
arrive through desktop drag-and-drop or through the system picker, which folder
menus ("Upload Files"), the tree toolbar, and the mobile browser header open.
On mobile the header button uploads into the folder currently on screen. A single upload runs at a time, in batches of three. Existing
names are never replaced silently: they collect into a replace-confirmation
dialog, which is dropped when the workspace or runtime changes. The feature is
present only when the runtime exposes `files.uploadFile`.

A failed upload names itself and its cause instead of collapsing into one
generic line: `uploadFailureOf` reads the `FilesystemError` the files API threw
and keeps the file name beside the reason, so the toast says which file was too
large (with the server's own `maxBytes` limit), which folder refused the write,
which folder fell outside the project, or which folder is gone. The cause comes
from the server's `reason`; a status alone is never read as one, so a 403 from
anything else (a proxy, for one) reports the unnamed cause. A batch reports
three rows and counts the rest. A file rejected before any request (an illegal
name, or the runtime changing mid-upload) has no server reason and reports the
unnamed cause.
