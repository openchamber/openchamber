# Shared Markdown rendering

## Ownership

This module owns shared Markdown parsing, sanitization, presentation, code highlighting, media lifetimes, selection copy and document windowing. Runtime adapters own filesystem access and authorization. Reply execution and SVG preview contracts appear in their sections below.

## Invariants

- File-reference caches shared across renderers contain lexical matches only. Resolution, existence checks and code-path annotations remain bound to the active runtime and directory; plugin lookups are synchronous and start no filesystem work. Pending confirmations coalesce, but negative results expire through the confirmation layer so newly created files can resolve.
- Mobile file taps retain text selection and native inline-code sizing. Adding `role="button"` makes code unselectable and applies the 36px mobile control height; surrounding links, buttons and disclosures retain their own clicks.
- A delayed mobile file confirmation checks that the session and directory still match before opening the Files drawer. Ambiguous matches remain distinct from missing files. The drawer opens on Files so the staged file is visible.
- Automatic file probes exclude emails, handles and digit-leading suffixes. Click classification stays broader so file-looking links cannot fall through to `target="_blank"`. An `@` with a slash can identify a scoped package path.
- File links that reach system reveal use the Files tree's runtime restrictions. Browsers and VS Code have no matching system-file-manager action.
- Scheme parsing avoids constructing a URL for ordinary highlighted identifiers and paths. Malformed href escapes retain their literal spelling.
- Unsafe or unsupported links remain inert after policy filtering. VS Code does not resolve web-session links against its separate session backend.
- An address written without a protocol becomes a link (`remarkBareLinks`) only in prose: a lowercase host under `com`, `org`, `net`, `io`, `dev`, `ai` or `ua` opens over https, and `localhost` or `127.0.0.1` with a port over http. A path, query or fragment in any script links whole; an address that runs into a character no address carries (`|`, `^`, `{`, `\`, a symbol) stays text, because a link to its prefix would go elsewhere. Such a link asks no third party for a favicon, since the agent never named it as a link. Code, math, existing links, raw `<a>` and `<code>` content, emails and paths stay text, as does a host with a capital letter. A copy returns the address as it was written, and an authored link whose label only resembles its address still copies as a link. Such a link is drawn left to right, so its slashes and port keep their order inside right-to-left text.
- A session link (`openchamber://session/…`) or a bare session id in prose becomes a link to that session (`remarkSessionLinks`). A bare id counts only as `ses_` plus at least 20 letters or digits, standing alone: one that runs into a word, follows a `/`, `=` or `.`, or carries a file extension stays text, as do ids in code and existing links.
- App-owned tracker, repository and commit routes take priority over extension claims. Click-time registry reads preserve that priority without subscribing every rendered link to registry changes.
- Extension identifiers have no browser destination and copy as plain text. If the extension disappears they become text again; an unavailable phone panel or project leaves an ordinary URL usable and gives an identifier an explanatory toast. Installing a linked extension folder still requires capability approval. Reference parsing leaves authored inline anchors and code alone because inserting links there can nest anchors.
- Author-provided HTML cannot supply application navigation metadata or arbitrary utility classes. Only approved language classes survive on code; surviving inputs are disabled checkboxes. Validated generated links can restore their application URL after hardening changes custom schemes.
- Media `src` values remain HTTP(S) or relative addresses. Local files use validated source metadata, and only the upload route produced by `projectUploads.ts` receives client credentials on the relay.
- A video with no `src` tries its sanitized `source` children in order, skipping media queries that do not match. Only documents have several candidates: assistant text keeps HTML inert, so its clips come from image syntax with one address and take one slot of the message media limit. A candidate keeps its own retry window and playback position through a token refresh.
- Relay, Capacitor with proxy headers and Android with an HTTP server read assistant clips, document files and project uploads through `runtimeFetch`. The assistant keeps the message grant and the document keeps its workspace scope. Each player owns its object URL until its source changes, the player unmounts or the owner disconnects. Reads stop after 30 seconds or 10 MiB, including responses without a reliable length. Only Download reads a larger file. Direct connections keep native playback and byte ranges.
- A document starts such a read only when the player comes near the visible part of its scroller, so opening a long README does not read every clip at once under the same deadline.
- An upload that cannot be read or decoded tries its host address in the native player, without client credentials, so a public clip over the limit still streams. `projectUploadHost.ts` recovers that address from the route. If the host refuses it too, an oversized or timed-out clip offers Download and any other failure links to the host. A read stopped by the deadline offers Download; a denied one does not. With several sources, the first oversized or timed-out one keeps its Download if no later source plays.
- Clips inside links keep a label so the link stays clickable. A linked picture with an image file name is still drawn in documents, even if its alt text names a video. The image reader cancels video responses, including uploads whose URL gives no hint of the type.
- Direction annotation runs after sanitization removes authored `dir`. Each prose block uses its own words, excluding code and independently resolved nested containers; adjacent raw HTML blocks contribute word boundaries. Uniform lists inherit their items' direction for markers and gutters, while mixed lists retain the surrounding direction.
- Math recognition preserves CommonMark code and link destinations. Bracket math occupies its own container-relative line so escaped bracket prose stays prose. Single-dollar candidates stop at actual link boundaries before parsing consumes link punctuation; interval brackets and comparisons remain valid math, and URL labels remain readable URLs. Currency-prefixed dollar signs (`HK$158`, `7,8 HK$`, `US$ 680`) neither open nor close inline math.
- Disclosure scanning identifies boundaries and reparses the summary and body with the same CommonMark parser, including nested disclosures and container-relative quote markers. Heading tags inside summaries become heading nodes without their attributes so titles render with raw HTML enabled or disabled.
- Static rendering drops only invisible top-level blocks and preserves inline joiners. Offline export shares the on-screen parser, policy and components, and awaits diagram loading before synchronous rendering.
- Highlights import failure leaves code plain for that runtime because the import compiles WebAssembly requiring SIMD. ANSI display strips escapes and uses plain-text lexing because ANSI tokens merge text and invalidate source offsets; copying retains the original fence source.
- Highlight colors use Markdown CSS variables, so cached results remain valid across theme changes. Syntax-variable resolution stays independent of highlighter registration so eager consumers do not load a renderer or diff stack.
- Highlight-cache keys include result kind and language and use content length plus 2 independent 32-bit hashes. Fingerprints avoid duplicating large sources as keys; a single 32-bit hash risks returning another source's rendered HTML at realistic cache sizes.
- Highlight-cache byte estimates are recorded once at insertion, with UTF-16 string estimates avoiding encoder allocations. Reads and eviction never rescan payloads, and a single oversized entry remains cacheable after other entries are evicted.
- Unchanged streaming code rows retain identity so React can skip them. A code block that mounts settled, which is every block of a row scrolled back into view, renders its highlighted lines as one HTML string per highlight result (`codeBlockHtml.ts`, the markup the element-per-token path builds) instead of a React element per token; a later result (a late highlight, file links confirmed after mount, appended code) rewrites only the lines whose tokens changed and keeps every line element (`useSettledCodeLines`), so a selection in an unchanged line survives as it does on the element path; carriage returns are written as character references, which the HTML parser would otherwise turn into line feeds; a block mounted while streaming keeps the element path for its whole life, so a selection in a line that did not change survives the stream's end. One string per block, not per line: a separate `innerHTML` per line cost more than the React elements it replaced (+12% script while scrolling), the whole block at once 16% less. An edit or context change creates a new lineage whose results cannot reuse abandoned-lineage output, even if the source later returns to an older value; exact plain-result hits still honor export and line-budget policy.
- Highlight style objects share identity by color and font style. Whitespace can merge into the following token to reduce spans, but inherits only foreground color so backgrounds and decorations do not expand into it. Superseded streaming results retain only a small recent set.
- Mermaid geometry survives row remounts and fullscreen previews in the shared 100-entry cache. CSS palette variables let the same geometry serve every screen theme. Unrelated toolbar or context changes leave the viewer-mutated SVG subtree intact.
- Mermaid exports resolve only known palette references against the original uncropped geometry. Serializing the panned DOM would export the user's viewport and unresolved theme colors.
- Mermaid fitting reads all sizes before writing any viewBox and waits for its 2-frame settle. Content bounds never come from the user-controlled viewBox. Hidden or zero-size containers retry on resize before revealing fitted content; unrecognized bounds leave the native SVG visible.
- Mermaid primary-pointer starts clear stale gesture state after a lost pointerup. A finger remaining after a pinch cannot pan until a new gesture, preventing a jump. Hiding toolbar buttons leaves drag, pinch and modified-wheel zoom enabled.
- Mermaid controls occupy their own row or the surrounding surface's header, so appearing controls neither cover the diagram nor move it.
- Walkthrough uses the panel width for prose and diagrams. Only Story opts into
  adaptive layout, full-contrast labels and height based on SVG proportions.
  Cache layout in 64px width bands to avoid relayout on every pixel of a drag.
- Pele reserves `end` for block endings. If sequence parsing fails, retry with
  the first letter of an actor named `End` escaped, preserving block endings.
- Document media proximity uses a vertically overflowing ancestor. A horizontally scrolling table can compute `overflow-y: auto` without being a vertical viewport and must not make every contained image appear near. A picture is observed for its box because its sources have none.
- Document media retains its placeholder box until an address arrives so alt text does not replace its layout. Source media queries gate reads, including theme-specific picture sources; data URLs already contain their bytes and need no second viewer read.
- Only assistant message parts participate in the message gallery and equal-height image rows. Tool output, reasoning and user text retain plain media behavior; bare clip URLs become players on document surfaces.
- Image grants are issued and consumed on the server that owns the directory. A runtime switch aborts a pending save because the same path can name another file on another server. Grant preparation includes the render call identity so the server applies the page's weight budget.
- Opaque-origin rendered pages receive validated image bytes as data URLs because passing an authenticated asset URL would expose its auth token to page scripts. VS Code uses its workspace-only filesystem bridge with the same size and signature validation because it has no message-scoped temporary-file grant route.
- Message parts share gallery entries only while their React-owned image is mounted and loaded; entries retain no resolved URLs. Dropped tunnel reads are retried on the next open, and remote images are not fetched for viewer saves.
- Media ownership includes the runtime and settled assistant text even when paths and IDs match. Color-scheme or callback changes preserve loaded assets; streaming text, tool output, reasoning and documents do not recreate ownership on every text update. Hidden providers reconcile missed endpoint events, including same-key renewal, and connect before child passive effects resolve sources.
- Media cancellation links the owner signal with opener signals and read deadlines without requiring `AbortSignal.any` or `AbortSignal.timeout`, which older iOS WebViews lack. The fallback removes its abort listeners when the read aborts or settles, so finished reads do not stay attached to a long-lived owner.
- Media nodes register in effects before viewport callbacks or microtasks request a batch, so embedded images share the same cap. Tool and reasoning local mode keeps its direct local-source policy; only assistant media uses message grants or the workspace bridge.
- Selection serialization reads semantic source metadata before removing chrome. KaTeX contributes its TeX annotation once, file references remain plain paths, and images use authored source addresses; authenticated loaded URLs never enter copied Markdown. Layout-only word joiners are omitted.
- Selection copy preserves formatting for reading and prompt reuse without promising byte-for-byte round trips. Plain copy emits visible labels and tab-separated table rows while retaining TeX. Native code-row newline placeholders contribute exactly one empty line, and emphasis markers hug their text.
- Rich clipboard HTML removes loaded media URLs and source-set metadata while retaining labels, so pasting cannot initiate image or video requests. Media controls and link-preview wrappers must not retain application actions in the copied document.
- A cross-block selection restores missing ancestor shells because `cloneContents` omits them; a selection within one text block copies the text without enclosing list or table markers. Code-only selections retain row and language shells but stop at the code card. Partially cloned code shells cannot copy the full source; only the boundary ancestor chains need coverage checks, while contained middle subtrees retain metadata.
- Cross-row copy combines Markdown roots only when both selection ends belong to the same answer, in transcript order.
- Windowed document placeholders preserve measured height and collapsing edge margins so unmounting keeps scroll positions stable. Resize observation handles movement from surrounding content without scrolling; a hidden scroller preserves its current mounted set until geometry returns.
- Whole-document readers such as find and heading navigation hold all blocks mounted. Selections retain their ends and mount every block when they cross placeholders, otherwise copying would read empty boxes. Detaching releases selection holds because the collapse event will no longer be observed; synchronous holds run only from event handlers and are effective only after the window attaches.
- User-toggled disclosures and playing media stay mounted to preserve state and playback position. Summary clicks identify user changes because `toggle` also fires when an open disclosure is inserted.
- A finished diagram whose renderer is still loading shows its source inside the drawn diagram's fixed-height viewport, so the drawing does not move the chat. If the renderer fails to load, the source takes its own height.
- A finished diff keeps showing its source until the diff library has drawn the lines, which it does a few frames after mounting. The first time, the chat moves once by the difference. The drawn height is saved per source and width (`lib/measuredHeights.ts`), and the next opening gives the box that height from its first commit; the source scrolls inside it. Lines wrap, so a height from another width is not used.
- A chat image saves its pixel size per directory and address. The next time, its label sits in a box of the image's final shape, and a row of images is laid out as a row from the first commit. The box follows the available width, because it keeps the ratio and not a height. An image that fails to load gives the space back and is forgotten. An image never seen before, or a file replaced by one of another size, still moves the chat once.
- Tables measure only after streaming settles to avoid a forced layout on every update. The first measurement runs in the layout effect of the mount: an unmeasured table hides its heading row, so waiting for the resize observer paints a frame without it and then moves a chat that sits at its end by the heading's height. Later ones come from the observer. A table that remounts (its row scrolled back into view) takes the natural column widths it measured last time, kept per parsed table node, which the parse cache keeps for the same text, while the font, the code font and size its cells' inline code uses, wrap setting, direction and surface match, and never from a measurement taken while fonts were loading; it skips measuring every cell and the render that applies the widths. An inline widget whose content changes asks its table to measure again (`TableRemeasure`): the service usually answers after the first measurement, and the fixed column would cut the answer. What each widget showed is kept with the remembered widths, so an answer that came while the table was scrolled away counts too. The chat scroller in the kept geometry is held weakly, so the cache keeps no detached transcript alive. Capped-column flags and their shared map change only with content or cap status, since rebuilding the map during resize rerenders every cell. Table copies preserve already escaped links without escaping them again.
- Only settled, top-level assistant tables in the main transcript can expand. Each table keeps its own toggle and measures the nearest chat scroller that contains it, so retained timelines cannot read another session's scroller. Expansion widens only the table's scroll area inside the message gutters, anchored to the chat panel whatever the table's own text direction; tables inside quotes, list items or disclosures, prose, sibling tables, toolbar placement, exports, and other Markdown surfaces keep their existing measure. Settled chat tables show inline-edge fades while that side has hidden columns, even when collapsed. An expanded table records its message-width column widths, so the message image export, which clones the live DOM, draws it collapsed and without fades.
- Header measurement preserves rendered cell styles and the longest unbroken word. Short columns keep natural width; once horizontal scrolling is required, squeezing long text to the minimum only makes cells taller.
- Diff parsing loads only for settled, bounded patches. Headerless model snippets receive parser-only coordinates; copy retains the original source. Suggestion fences use review context and its excerpt, show additions when no excerpt exists, and stay ordinary code outside a review comment; an empty hunk side names the preceding line.

## Decisions

### Why link icons wait for a policy check

Markdown and web fetch rows use the same local GitHub, GitLab and globe symbols. Only visible public HTTP(S) names may replace the globe with a Google favicon. Each visibility batch checks the current server or extension policy before assigning any image URL. A startup snapshot can outlive a policy change. Enterprise mode, an unavailable policy, an IP address, credentials or a private name keep the local symbol. Name checks cannot identify every private service under a public domain.

### Why bare links cover 7 domain endings and lowercase hosts only

Linking every registered ending turns file names into links to strangers' sites: `README.md`, `main.rs`, `deploy.sh`, `app.py`, `backup.zip` and `demo.mov` are all valid domains, and so are `user.name`, `user.email` and `test.run`. The list holds the endings agents wrote real sites under in 5,663 messages of recorded sessions (`com` 22 times, `dev` 7, `ai`, `io` and `net` once each) plus `org`, and `ua` at the maintainer's request; `app` stays out because of `OpenChamber.app`. A host with a capital letter is a name in a sentence: 116 of the 151 host-shaped words under the first 6 endings were "GitHub.com" or "GitLab.com", some as "GitLab.com/self-hosted". With both rules and those 6 endings the same messages give 41 links for 3% more parse time, 38 of them real addresses and 3 the phrase "non-github.com hosts", which links because a hyphenated host is a valid one. A loopback host needs its port, since "localhost" alone is a word.

### Why media cancellation links signals itself

Some iOS WebViews before 17.4 have no `AbortSignal.any`, and older ones have no
`AbortSignal.timeout`. Document reads and saved copies need cancellation from
either the owner or the opener, plus a deadline for document reads, so the
fallback wires listeners into a fresh controller and removes them as soon as
the request ends. Native `AbortSignal.any` is used where it exists; the
deadline is a timer either way, because it can be cleared when the read settles.

### Why a remounted block reuses its parsed tree

Streamdown parsed and transformed every block again whenever the block rendered, and the transcript remounts a row each time it scrolls back into view. Our patch (`bun-patches/streamdown@2.8.3.patch`, `ocParsed` in the block renderer) keeps the tree `runSync` returns per processor and source text, at most 400 blocks or 200,000 tree nodes per processor, oldest first out. A block over 32,000 characters or 50,000 nodes is parsed every time and never admitted, so one long file preview cannot flush the chat's entries, and the budget counts nodes because math expands a few characters into many. Streamdown already shares one processor between renderers whose plugins are the same functions with the same options, so the same source through the same processor gives the same tree; the plugins here read nothing but the source and their options. The tree is never handed out for mutation: when a block asks for URL transforms or element filtering, which rewrite the tree in place, it is parsed afresh. React elements are still built per render, because the components object is new per renderer. Scrolling back and forth through a long chat, parsing fell from 1.1 to 1.9 ms/s to under 0.1. Carry the patch over when bumping streamdown.

### Why our own `pre` and not Streamdown's

Streamdown's default `pre` puts a `div` around every code block, and the native transcript builds the block without one. `MarkdownPre` returns the block itself, so both renderers keep the same tree, and sets `data-block`, which Streamdown uses to tell a fence from inline code.

### Why renderer identity stays fixed for a mount

A renderer uses the already loaded implementation synchronously when available,
avoiding Suspense's delayed reveal even for a resolved import. That choice stays
fixed for its mount because replacing a lazy component with the loaded component
would remount content and reload media.

### Why a live part keeps its block tree after settlement

Settlement preserves the streaming part's mounted blocks and their media. Already
completed history uses whole-document static rendering; windowed documents use
block splitting unless footnotes or link definitions require the whole source.

### Why streamed blocks appear without a fade

A block committed mid-stream used to fade in over 320 ms, staggered by 55 ms
when several arrived together. Each fade restyled its block on the main thread
(355 animation style recalculations in a 26 s M5 stream trace) and kept
Layerize busier, and dropping it cost 4.6 to 6.3% less renderer CPU on the
stream in paired runs. A block now appears in place at once, in the native
transcript and in the React renderer alike.

### Why static Markdown bypasses the block splitter

Static rendering consumes the complete document. Bypassing Streamdown's unused
split avoids running a full-text lexer whose result static rendering discards.

### Why parser switches and not source escaping for literal text

Disabling HTML and character references in the parser preserves typed characters in prose, code and formulas. Escaping the source makes entities appear literally in code and can break formulas.

### Why lazy renderers and not eager Markdown imports

SVG diagrams load Pele core, DOMPurify and the requested diagram type on demand. Links and images are disabled. Sanitize before caching the generated SVG. ASCII alone loads beautiful-mermaid with ELK. Image export waits for the diagram types found in its first render; clipboard text keeps the original source. UI blocks load on first use with a code fallback, and command blocks load their session-sync dependency only when needed.

### Why synchronous highlighting and not a later paint

Highlights runs on the main thread so synchronous consumers can paint highlighted code in the first frame. The recorded cost is about 1 ms per 100 KB, and content-addressed caches prevent repeated tokenization of unchanged sources.

### Why heading-based table identity and not an order number

Persisted table widths use headings for identity because inserting a preceding table changes ordinal positions.

### Why table expansion widens the scroller and not the Markdown root

The expanded scroller can use the transcript's spare width without changing the message column's measure. Its toolbar stays anchored to that column, and the prose and other tables keep their existing layout. A right-to-left table's frame grows leftward from its own start edge, so its offset is measured from that edge; a direction change remeasures, because no size an observer sees changes with it.

### Why nested tables keep the message-width layout

A table inside a Markdown quote, list item or disclosure stays within that container's indentation. Only a top-level assistant table can reach into spare transcript width; chat tables in either state still show fades for hidden columns.

### Why document windowing and not mounting the whole document

A full 340 KB document costs 470 ms to open in the recorded measurement. Windowing limits the nodes laid out and serialized for accessibility during panel resize while the first 24 blocks can paint before viewport attachment.

### Why read-only previews opt in to hosting the diagram viewer

Mermaid clicks report through `onShowPopup`, which chat messages pass down from their message-level `ToolOutputDialog`. The Files Markdown preview, plan view, reference preview and skills page host no dialog, so they pass `hostsDiagramPreview` and `SimpleMarkdownRenderer` hosts the viewer for them. An implicit fallback for every caller was rejected: form Markdown, the reasoning and subagent output inside the tool-output dialog, the viewer's own diagram and the standalone `.mmd` preview would each open a modal of their own, so a click there stays inert. A caller's own `onShowPopup` always wins and the hosted viewer never mounts.

The viewer module loads through `useOnDemandComponent`, not `React.lazy`: a rejected `lazy` import reaches the document's error boundary and replaces the Markdown, while here a failed load drops the preview, never sets `isImagePreviewOpen` and the next click loads again. The viewer is the topmost dismissible layer (`usePreviewDismissLayer`): it sits above mobile sheets, registers with `mobileBackLayers` so the phone's Back closes it before the sheet or file under it, and takes Escape on the window in the capture phase so a Base UI dialog or sheet beneath it does not close on the same key. The global `isImagePreviewOpen` flag follows the viewer itself: `useToolDialogEntry` sets it when the dialog opens and clears it when the dialog closes, unmounts or is hidden with its session, so no caller writes it.

# Markdown file references

## Ownership

The shared renderer classifies and confirms local references before opening them through the active runtime's file viewer or editor. Filesystem access and authorization remain with the runtime adapters.

## Invariants

- Ordinary link hrefs are percent-decoded once. Inline code, fenced code, and path-looking link labels remain literal paths.
- Reference suffixes are parsed before ordinary href paths are decoded. Encoded filename characters do not become line references or anchors.
- Confirmation and clicks use the same input kind. Confirmation results distinguish hrefs from literal paths and retain directory/runtime scope.
- Existing file-URL handling, file classification, and final-path containment checks remain in place.
- Ordinary local hrefs bypass prose-only filename filters. External schemes and protocol-relative URLs are rejected before decoding.
- An identifier an extension claims (`remarkGuestLinks`) is a link with no href and `data-oc-guest-link`, which only that parser sets (`rehypeMarkdownPolicy` drops it from authored HTML). `MarkdownLink` draws it before any file, anchor or browser branch, so it never reaches file-reference classification; a claimed https link is checked against the app's own link readers at click (`guestLinkClick.ts`). The contract is in `packages/sdk/DOCUMENTATION.md`, *Links in messages*.
- A link an inline widget's URL trigger matches (`inlineWidgets`, assistant text only, `markdownInlineWidgetLink`) is drawn as that widget (`InlineWidget.tsx`) once the reply settles, in `MarkdownLink`. The native view mounts such a link as a span island from the start, so React draws it in both renderers and it changes from link to widget when the island re-renders with the settled presentation; a settled block is never rebuilt. A plain click runs the widget's own action, or follows the link when it has none; a modified, middle or auxiliary click takes the link's usual route. The link and the buttons are siblings inside the chip, never nested, so each is its own keyboard stop; parts after a button repeat the link outside the tab order, and a widget of buttons alone gets its identifier as the link. An image export draws the widget inert with what the window last had for it (`purpose: 'image'`), from the rules its caller passes: `renderMarkdownForExport` renders outside the chat, so it has no catalog of its own to fall back on; a copy keeps the link. The contract is in `packages/sdk/DOCUMENTATION.md`, *Inline widgets*.
- Encoded edge spaces remain part of the filename during resolution, existence checks, and file-tab navigation.
- An unconfirmed file link is checked at click time. It opens one matching path, while missing and ambiguous matches show a toast. When the existence check itself fails, VS Code opens the joined path in its editor, which also reaches files outside the workspace folders that the webview may not read. When the joined path is missing and the name search fails, every runtime shows "Couldn't open", since the editor would open a path known to be missing.
- A short link the render matched by its ending is checked again at the click (`useOpenTappedMarkdownFile`): if that file is gone, the click resolves the link anew. A click's name search asks for `live=true`, which leaves out deleted files Git still tracks and lists the workspace again after a cached miss. Lookups during render stay on the cached listing.
- Name-search results retain the session's directory key, so files found on another machine open there.
- In the desktop shell, a link to `/api/fs/raw?download=true` on the window's own protocol and host saves the file through the runtime files API's `downloadFile`, the Files view's save path, so it uses the active runtime and its credentials. A link whose text names an existing project file still opens that file first, as on the web. Other runtimes leave the link to the browser, which follows it to the server's attachment answer.
- A drag that starts on an inline-code or fenced-code file reference selects text as it does in surrounding prose, and the click at the end of that drag opens nothing (`activateMarkdownFile`), also when the pointer moved more than a few pixels at any point of the press but the browser selected nothing. Only a click a pointer produced ends a press (`detail > 0`), so `element.click()` and keyboard activation still open the file after a press released elsewhere. A file reference has no chip padding, so its edge starts a selection like the text around it. A plain click focuses the reference before opening it, as before, so Enter or Space works on it next. The code reference gives up its tab stop for the press (`releaseFileReferenceTabStop`), because Chromium moves focus to a tab stop on mousedown and a drag from a focused element never becomes a selection. A file reference drawn as a link keeps the browser's link behavior: a drag from it starts a link drag.

## Decisions

### Why a code line is as wide as its text and not as its block

Opening a side panel narrows the chat. Lines that fill the block are laid out
again for every new width, and with accessibility on, which Raycast and similar
Mac tools cause, Chromium then rebuilds and sends every token of the block on
the frames of the panel's motion. A line sized to its text, up to the block's
width, keeps its layout until it really has to wrap.

### Why the phone checks inline code and file links on tap and not ahead of time

The phone makes no file requests before the user acts, so path-looking inline code cannot show that it is a file, and a link's short path (`scripts/intro.md` for `docs/scripts/intro.md`) is not resolved yet. A tap asks once and either opens the file or shows a toast. The answer skips the stat cache: a cached miss would keep saying "not found" after the file appears, and the cache records a failed request as a miss.

### Why explicit href input and not decoding every reference

The same resolver receives URLs and native path text. Explicit input kinds preserve a native filename such as `50%25off.md` while resolving the href `50%25off.md` to `50%off.md`.

### Why suffix parsing precedes ordinary href decoding

A literal `#L12` suffix denotes a line reference, while `%23L12` can belong to a filename. Decoding first loses that distinction and can select the wrong file.

### Why explicit local hrefs bypass prose filters

A link target can contain repeated spaces, angle brackets, or encoded `://` in its local path. Prose filters would reject these filenames and let the browser open a new tab. Scheme checks run on the encoded target so external URLs remain external.

### Why decoded href paths preserve whitespace

Text references are trimmed as prose, but an href's encoded edge spaces identify a different file. Href resolution opts out of trimming, and stat checks and absolute file-tab targets retain those spaces.

### Why the desktop saves a download link in the renderer and not in Electron main

A desktop window sends a `target="_blank"` link to main's popup handler, which used to refuse it, and in packaged builds the relative link points at `openchamber-ui://app`, where no API answers. Main could download it, but main only knows the address and token the window was created with: a host switch inside the window does not tell it, so the file would come from the previous server, and a relay window has no address at all. Main also cannot tell the app's own click from a sandboxed HTML preview that opens the same URL. The renderer's `downloadFile` follows the active runtime, attaches its credentials, works over relay, and a preview frame cannot call it.

### Why a code file reference drops its tab stop while the pointer is down

The code reference keeps `role="button"` and Enter/Space activation, but Chromium focuses any tab stop on mousedown before it decides whether the gesture is a drag. A drag that starts inside the now-focused reference never becomes a text selection, so the release reads as a plain click and opens the file. Removing `tabindex` for the press and restoring it on the next task leaves keyboard access intact while the browser starts the selection as it would in ordinary prose. A reference drawn as a link keeps its `href`: the browser owns a link drag from it, and disarming the link for the press would take that away.

### Why a flow construct plus a block merge and not a text construct

Multiline bracket math uses a concrete micromark flow construct because text constructs end at paragraph breaks; concrete flow keeps blank lines and Markdown-looking formula content inside the equation, while rejecting lazy container continuation. The equation ends at the first line that is a standalone `\]` or ends in `\]`, the same close the text construct accepts, so prose after `x\]` never joins a formula that a later `\]` would otherwise close.

`parseMarkdownBlocksWithMath` (`mathBlocks.ts`, free of the renderer's plugins so the chat timeline can import it eagerly) rejoins Streamdown chunks split inside a closed equation for streaming and windowed rendering and for the settled answer's row cuts; its opener, close and fence rules must agree with the tokenizer so splitting cannot change the rendered formula. It only needs to handle top-level equations: Streamdown keeps a whole list or blockquote, nested ones included, in one block, so an equation inside a container is never split. That is why a chunk that starts a fence, list, blockquote or indented code never opens a join, and the opener rule is document-level (a standalone `\[` indented at most three spaces).

Streamdown itself joins chunks by counting every `$$`, so one in code or prose cut a later equation in half and glued the next prose to it. The wrapper hides dollar signs from Streamdown and joins `$$` equations itself. An equation opens on a line that starts with `$$`, or that ends with it when text follows on the next line, and closes at the next `$$` outside code. `$$` in a fence, a code span or the middle of a prose line opens nothing. An unclosed `$$` joins the rest of the document, as the tokenizer reads it; an unclosed `\[` joins nothing.

Without a `\[` or `$$` anywhere in the source, no chunks can join. A shallow copy skips the delimiter scan across all completed blocks and keeps Streamdown's cached array private.

The flow construct interrupts a paragraph only when the equation crosses a blank line. One that closes inside the paragraph is left to the text construct, which keeps the inline precedence of code spans around delimiter lines.

# Commands run from a reply

## Ownership

A `bash`, `sh`, `shell` or `zsh` fence in a finished assistant reply has a run button (`MarkdownCode`, and `ReplyCommand.tsx` loaded with the first such block, so the session sync stays out of the Markdown renderer). `@/lib/opencode/reply-command` owns the messages a run adds to the transcript and how to read them back; `@/sync/reply-commands` starts a run and watches it. OpenCode runs the command through `session.shell`, the route of `!command`, in the session's own directory and shell.

## Invariants

- A run takes three synthetic messages around OpenCode's shell message, all hidden from the timeline: the note (`openchamberReplyCommand`), OpenCode's completion, and the continuation with `resume: true`. The note carries the reply, the command and both client-minted ids.
- The note is the only link from a block to its run. A block finds its run in the transcript, so its output and status survive a reload and show in every client.
- The agent is continued once per run. The continuation id is fixed at the click, so a second client is refused as a repeat.
- A continuation goes out only after OpenCode's completion message, so the output is in context first. A command the user stopped gets none.
- A run started here is watched from the event stream, because its block can scroll away or its session can close. After a reload the block continues any run still owed one.
- The block shows the run instead of the shell row. A run whose reply is outside the loaded history keeps its row (`dropReplyCommandRows`).
- Run controls require a finished reply on a surface with controls because a streaming command could execute an incomplete source.

The separate terminal action (`replyTerminal.ts`) starts a command-mode runtime terminal in the reply's directory. It never adds transcript messages or continues the agent. It is available on web, desktop, hosted mobile and Capacitor; VS Code has no integrated terminal and Mini Chat has no terminal panel, so neither shows it. A `bash`, `sh` or `zsh` fence runs in that shell, and the server refuses one it cannot find, which the action shows as a start error instead of running the text in the wrong shell; a `shell` fence uses the user's terminal shell. Control characters a fence can carry are stripped the way project actions strip them, because the text reaches the shell as an argument.

The session is created before its tab is published, so the terminal view cannot auto-create an interactive shell for the new tab, and its id doubles as the tab id, so the server's listing adopts it into that same tab, whether it arrives before the create response or after a reload. A response without command mode comes from an older server that opened an interactive shell instead: the action closes it, drops any tab the listing already adopted for it, and shows the start error. The action opens the mobile workspace when mounted, otherwise the desktop context panel, and opens neither when the user switched to another conversation meanwhile: the mobile drawer shows the current conversation's terminal, not the one the command runs in. The tab never closes on its own (`components/views/DOCUMENTATION.md`, *Terminal tabs whose shell exits*), and interactive Restart is disabled because the server cannot restart command-mode sessions.

## Decisions

### Why a note in the transcript and not matching by command text

`session.shell` takes no metadata, and a typed `!ls` after a reply that suggested `ls` would look the same as a click, so it would lose its row and wake the agent. A note costs one line of context and is what OpenCode stores.

### Why the client continues the agent and not the server

The VS Code extension has no OpenChamber server, and a server runtime would need its own persistence and delivery loop (`dispatch-results`) for what the event stream and the block already cover. Nothing continues the agent while no client is open; the block does it when the session is next opened.

### Why the output is drawn like a shell tool row

The tool row is the one place that already turns terminal bytes into text (`renderTerminalOutput`: colour codes, `\r` progress lines) and highlights a settled output as `bash`, so a block and a row read the same. While the command runs the block stays plain, because each poll would highlight again. The highlighter's code background stays transparent because the surrounding block already supplies the surface.

### Why the output of a stopped command comes from the live view

OpenCode drops the output when the shell is removed and records "output is no longer available". The block keeps what it had read, and after a reload shows the status alone.

# SVG fences in document previews

## Ownership

An `svg` fence in the Files Markdown preview draws as an image (`MarkdownSvg`). The preview opts in with `svgFences`; chat, tool output and copies keep the fence as code.

## Invariants

- The source is loaded only as `<img src="data:image/svg+xml;…">`. It is never inserted as markup, so its scripts, event handlers and external loads do not run. `svg` stays in the strip list of `streamdownPlugins.ts`, so inline `<svg>` in Markdown is still dropped.
- Source with a `<script` or an inline `on…=` handler stays an ordinary code block (`MarkdownCode` decides before `MarkdownSvg` mounts). The image load is what keeps scripts from running; the check only lets the reader see what the file carries, so a miss costs nothing.
- The image sits on a white surface (`bg-white`, as the pairing QR does). An SVG is drawn for a light page and an image does not see the app theme, so black strokes on a transparent background would vanish in dark themes. A `prefers-color-scheme` rule inside the file is not relied on: Safari ignores it for images.
- Source the browser cannot draw (the image `error` event) goes back to the ordinary code block, with its header and Copy: `MarkdownSvg` reports the failure through `MarkdownSvgFailureContext` (`MarkdownPresentationContext.tsx`), and `MarkdownCode` keeps the failed source so it does not mount the image again. A changed source is tried again.
- The figure sits in a `data-streamdown="svg-block"` wrapper that carries `data-oc-svg-source`. Selection copy (`selectionMarkdown.ts`) rebuilds the `svg` fence from it, as it does for mermaid, so a copy never pastes the data URL.

## Decisions

### Why an image and not inline markup

Raw SVG fences stay isolated in an image. The Mermaid sanitizer handles only markup generated by Pele. A static image does not inherit page fonts or `currentColor`.
