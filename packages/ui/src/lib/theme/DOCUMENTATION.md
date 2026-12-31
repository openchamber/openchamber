# Theme definitions and rendering

## Settings selection adoption

The theme provider owns selection readiness. With system following off, a
recognized `themeId` selects its actual variant even when `themeVariant` is
stale. An unavailable selected palette leaves the current selection on screen
until a reload supplies it. Local selection intent, another window's selection,
a newer settings read and runtime switching cancel pending adoption; unrelated save echoes leave it
pending. Settings refreshes adopt selections without saving them back.

### Why incoming System mode checks the OS before adoption

A forced-light window can run on a dark OS. Switching it to System before its
dark palette loads would show a fallback. Adoption checks the current OS
variant before changing mode and checks it again when palettes arrive, so it
waits for the palette the window will actually render.

`definition.ts` parses authored JSON into the complete runtime `Theme`. Built-ins and custom-file responses use this same boundary. Embedded windows receive an already resolved theme. The server checks required authored roles and file limits; the UI validates all supported overrides before rendering. An invalid sibling is skipped, while an invalid response shape leaves the previous custom library intact. Theme values are written into a `<style>` element, so the boundary also guards CSS: a colour must be a hex value, a keyword or a colour function (`rgb()`, `hsl()`, `oklch()`, `color-mix()` and kin), and fonts and transitions may not contain `; { } < > \` or load anything (`url()`, `image-set()`, `@import`). A theme that fails is skipped like any other invalid sibling.

A theme describes its whole look as values; it carries no CSS and names no selectors, so the same file can drive a renderer that has no CSS at all. Beyond colors and `config`, `definition.ts` reads `windowTint`, `corners` (a 0 to 2 scale for every radius), `background` (a picture file beside the theme, its `fit` and `position`, a `dim` layer in `dimColor`, a `grid` or `dots` pattern), `parts` (a fixed set of options per part: chat, context panel, work status, user message, composer, session row), `states` (the same look fields plus partial `colors` without `syntax`, per `activity`, `agent` and `daypart`) and `fontFiles`. `colors.surface.edge` colors the hairline ring of raised surfaces. These look fields are parsed leniently: a value the schema refuses is dropped with a console warning and the rest applies, so a theme being edited live never falls back to the default over one typo, while invalid colors still skip the whole theme as before. A state's `colors` are resolved in `definition.ts` against the theme's authored colors, so derived roles (hover, foregrounds, diff tints) follow the state's base colors; the resolved theme keeps them in full, and the custom theme cache parses them again unchanged. The server adds `backgroundImageRevision` only while it can serve the picture.

`themeLook.ts` turns those values into one adopted stylesheet after the app's own. Every value is typed (a colour that passed the colour check, a number in range, an enum), so the sheet needs no cleaning. The selectors it writes are internal: `data-theme-part` on the parts below, the root state attributes `data-oc-activity`, `data-oc-agent` and `data-oc-daypart` (`ThemeStateAttributes`, mounted by `SyncAppEffects` and the mini chat), and `.chat-scroll-fade`. Themes never see them, so markup may move. A state's rules hang off its root attribute, and states are written in a fixed order, daypart, agent, activity, so where two hold at once and set the same value the later wins. For a state's colors the sheet carries only the variables the state changes, compared line by line with the theme's own variable sheet; so a later state cannot set a role back to the theme's own value while an earlier state has changed it. States leave `syntax` out because chat code reads syntax variables computed from the base theme (`markdownSyntaxVars.ts`, written inline by the native transcript). The backdrop is one rule over per-layer variables (`--oc-backdrop-pattern`, `-dim`, `-dim-color`, `-image`), and each scope sets only the layers it names, so a night pattern and a busy dim hold together. `corners` sets `--oc-corners`, which every radius token and the app's fixed-radius panels multiply by. `themeBackground.ts` downloads the picture once per runtime, theme and revision into a blob URL held in `--theme-background-image`, which the backdrop layer reads; the previous picture is cleared as soon as the key changes, so it never shows under another theme.

Chat and context panels share the canvas fill and corner scale. The sidebar, header and rail share a tinted workspace behind them. The chat frame keeps its canvas under the artwork, including while the picture loads. The docked Work Status column stays transparent so the canvas continues between and below the cards. The floating popover keeps its own surface so text behind it cannot show through. The look sheet hides chat edge fades when it paints the backdrop or supplies a chat fill, since the canvas fades would otherwise look like strips across the picture.

### Why a theme is values and not CSS

Theme CSS reached the markup through selectors, so every theme would break when the UI moves to a renderer without CSS, and the app's markup could not change without breaking people's themes. Values the app reads (`parts`, `states`) survive both: a part keeps its meaning whatever draws it. The cost is reach: a theme can do only what the option list offers, and a new look needs a new option in `definition.ts` and `themeLook.ts`. The earlier CSS path also needed a two-pass sanitizer against `url()` exfiltration, since the main app has no Content-Security-Policy; typed values remove that risk instead of filtering it.

### Why pictures go on a backdrop layer and not on the workspace

`ThemeBackdrop` fills the chat frame in `MainLayout` and the main area in `MiniChatLayout`. Its background is fixed to the viewport so opening a panel on either side crops the picture instead of moving or scaling it on every frame. Full-page surfaces and the detached context window have no artwork. The workspace must not become a stacking context (`isolate`, a z-index, a transform): body portals such as the comment highlight in `TextSelectionMenu` sit at `z-[5]` and rely on the composer and header covering them. On mobile `backdrop` is the app shell in `MobileApp`, which is the size of the window already: on a tablet the inline sidebar and workspace panel resize the chat column, and they paint their own opaque background over the shell.

### Theme packages

A `.octheme` file is a stored or deflated zip with one top-level theme JSON and the picture and fonts it names (`domains/octhemes/packages.blood` on the server, `themePackage.ts` and `useThemePackageInstaller.tsx` here). Installing takes two requests. The first (`mode=inspect`) parses the package without writing anything and returns the theme JSON as it would be written, the package's SHA-256 and the installed theme it would replace, with a revision (the SHA-256 of its `<id>.json`). The UI checks that JSON with `themeSchema`, which is stricter than the server's loader, asks before a replacement, checks that the same server is still connected, and only then sends the package again with the digest and the id it agreed to replace. The server refuses a package whose digest changed (`changed`, a link that serves other bytes the second time), a replacement of a theme that changed since the prompt (`changed`, another window replaced it meanwhile), and a replacement that was not agreed (`conflict`). The UI runs one install at a time, prompt included, so two queued links never answer each other's prompt.

An export removes hidden data from the picture (the Blood host, `domains/octhemes`): GPS, camera, dates, comments, embedded originals. Pixels, the colour profile and EXIF orientation stay. A picture it cannot parse fails the export rather than leaving with its data. The gallery refuses pictures its own metadata filter would change, so both filters must agree.

Writing is serialized with deletes and exports, and the theme JSON is the commit point; the install returns the theme as committed, read inside the same turn. Pictures and fonts get content-hashed names owned by the theme id (`<id>-background|ui|code-<hash8>.<ext>`), so a new generation never overwrites the files the current JSON points at. A file already under that name is reused only when it holds exactly the expected bytes, otherwise it is rewritten. They are written first, then the JSON through a temporary file and a rename. A failure before the JSON lands removes only the files this attempt created, and the installed theme stays whole. After the commit, owned files the new JSON does not name are removed, never a file another theme names; names compare without case, as the default macOS and Windows file systems resolve them. A theme whose id lives in a file of another name, or whose `<id>.json` holds another theme, cannot be replaced from the UI (`locked`): writing there would list an id twice or overwrite an unrelated theme.

Installs by link (`openchamber://themes/install?url=`, desktop) are downloaded by the server, only from `openchamber.dev` itself and the gallery's published packages (`api.openchamber.dev/v1/gallery/themes/<id>/install|download.octheme`) over https with each redirect checked again: the link comes from any web page, and an open host list would let a page make the server fetch addresses on the user's network. Other API paths are refused because anyone can upload a gallery draft there before review. Links that arrive before the UI is up are queued and each gets its own prompt. Nothing in a package reaches the network on use: a theme is values, never code or CSS.

### Publishing to the gallery

The dialog suggests the cached public GitHub username for the current runtime if available.
The user can change the nickname before transfer and again before submission. It travels
in the URL fragment. The gallery does not sign the author in or verify the nickname.

**Publish to gallery** hands the exported `.octheme` bytes to openchamber.dev (`galleryHandoff.ts`, `useThemeGalleryPublisher.tsx`). After the user agrees, the renderer encrypts them with a fresh AES-256-GCM key and posts only the ciphertext, tag appended, without credentials. The website keeps it for 15 minutes. The key and IV travel in the fragment of the gallery link, which browsers never send to a server, so that link must stay out of logs, storage and error text. Web Crypto needs a secure page: plain HTTP on a network address gets an explanation.

The transfer reads the enterprise policy again right before it starts and refuses when the mode is on or the policy cannot be read. A server switch before the upload cancels it. Desktop opens the browser right after the upload. Elsewhere the dialog asks for one more click, since a browser silently blocks a window opened long after the click that asked for it.

### Why theme fonts are files and not `@font-face`

A theme names up to two font files in `fontFiles` (`ui`, `code`). The server serves them from the themes folder the way it serves the background image (`theme-assets.ts`: name pattern, size cap, signature sniffing, `O_NOFOLLOW`), and `themeFonts.ts` registers each as a `FontFace` with a fixed family name and sets `--theme-font-ui` or `--theme-font-code` to it. `useAppFontEffects` puts the variable in front of the default font stacks, so a theme font applies on its own while the user's font setting is the default, and a font the user picked keeps winning. A theme's `config.fonts` never reaches the screen: the font setting writes the same variables inline on the root, which outranks the theme's stylesheet. Fonts are files the server serves and not `@font-face` rules because a theme has no way to load anything else, and a `url()` would reopen a network path. The variable is set before the file arrives so the font stack falls back to the next family meanwhile instead of turning invalid.

Keep authored definitions separate from runtime colors. Optional values are meaningful defaults, not missing rendering data. `compactTheme` removes semantic defaults; the maintainer script checks resolved-color equality before replacing JSON files. Existing custom files are read without rewriting them.

`syntax.ts` owns syntax inheritance. Chat code, code views and the editor are highlighted by `@pierre/highlights`; `@pierre/diffs` uses Highlights too and Shiki where WebAssembly lacks SIMD, so every palette is built in two formats from the same resolved roles: TextMate rules in `buildSyntaxTokenRules`, and Zed token styles in `lib/shiki/zedThemeFromAppTheme.ts`, whose table maps each Highlights token name to a syntax role. Files, diffs and CodeMirror get concrete colors; chat code gets the CSS-variable form of each, so switching palettes does not require tokenizing code again. Highlights accepts only hex colors, so the Zed builder converts `rgb()` itself and other color functions through a canvas where a document exists. Changes to inheritance must preserve explicit overrides and pass compact round-trip tests.

Files, diffs and the editor highlight under a theme's render name
(`getThemeRenderName` in `lib/shiki/appThemeRegistry.ts`): its ID plus a digest
of its colours, also the name inside the TextMate and Zed theme objects. A custom
theme edited on disk keeps its ID, and @pierre/diffs ignores a second
registration of a name while the diff and highlighter worker caches key on it,
so rendering under the bare ID would keep the first version until a restart.
Pass the render name wherever a theme name reaches Pierre or the workers.

CodeMirror, Shiki/Pierre and chat/tool output use the authored
`syntax.base.background` directly, exposed as `--syntax-background` in CSS.
There is no global opacity or canvas-mixing adjustment. Built-in palettes keep
that background close to the canvas, using OpenChamber Light's quiet separation
as a reference. Their background-to-background contrast stays at or below 1.10;
this is a surface distinction budget, not a text contrast target. Custom themes
retain their exact authored background. Bodies and gutters use the same fill.

`color.ts` owns alpha composition and readable text selection. A solid status foreground is not the text for a tinted alert. `readableColors.ts` computes the palette used by both `cssGenerator.ts` and the extension host snapshot, including the corrected selection foreground. The SDK receives the computed text colors as required fields and applies them directly, without a second color algorithm. Color calculations run when the theme changes, not on each button render or session update.

For authoring and supported fields, see `docs/CUSTOM_THEMES.md`. Surface semantics belong to `.agents/skills/openchamber-ui-guidance/references/theme-system/tokens-and-examples.md`.

### Why native backdrops tint the workspace once

On Windows the transcript paints the same opaque canvas as its frame so
Chromium can scroll it without blending the whole layer over Acrylic.
Set `--oc-transcript-fill` to transparent when a theme or state supplies
artwork, a chat fill, or a surface that is not known to be opaque.

AppKit or Windows Acrylic blurs the desktop behind the window. The main and detached context
windows share `WorkspaceFrame`, which clears the document backgrounds and
marks the root directly: a root `:has()` query
made Chromium restyle the entire document several times per panel toggle.
Ignore legacy `parts.header`, `parts.sidebar` and `parts.iconRail` even in
states: a separate fill leaves a visible seam across the workspace.
The sidebar, header and rail share a single flat tint. Light themes mix the
chat background with 4% foreground. Dark themes use the original muted
sidebar colour. The chat and context cards share the same canvas.
Dark glass uses 46% tint opacity on macOS and 64% on Windows:
Acrylic passes more desktop colour through. Let bright wallpapers lighten
the sidebar so the blur remains visible on ordinary backgrounds.
Light glass stays at 86%. `windowTint` on the theme or a state replaces both color and
opacity. Without glass, composite it over the default solid fill so the
sidebar and its sticky headers agree. Never use the tint's alpha to enable
native transparency. Sticky headers stay transparent and clip the rows beneath them.
Reduce Transparency
restores the opaque workspace. This is independent of Linux window alpha.

### Why glass boosts alpha after blur over a native backdrop

Chromium composites a translucent filtered backdrop over its sharp source
([Chromium 380416865](https://issues.chromium.org/issues/380416865),
[Electron 39529](https://github.com/electron/electron/issues/39529)). On the
translucent workspace this can leave legible sidebar text under menus. Doubling
the blurred sample's alpha clamps it to opaque without changing its RGB or
the tint of the popup. Applying it before blur leaves sharp edges. A fully
clear sample stays clear. The filter lives with the glass workspace, and
its CSS reference on the root reaches portals outside the workspace.

### Why native transparency changes background tokens only

A theme sets how see-through a window is with the alpha of its surface colours
only; there is no separate opacity number, because theme files carry colours,
fonts and transitions. The provider turns the translucent block on only when
`desktopRuntime.ts` reports a window created with an alpha channel and
`hasWindowSurfaceAlpha` resolves an actual alpha below 1 on `surface.background`,
`surface.muted` or `surface.elevated`. `colorAlpha` in `color.ts` reads hex,
`rgb`/`hsl`/`hwb`/`lab`/`lch`/`oklab`/`oklch`/`color()` and named colours; a
value whose alpha needs a browser (`var()`, `color-mix()`, relative colours)
counts as unknown and keeps ordinary rendering, so an opaque `hsl(...)` never
switches it on. Web, VS Code, hosted mobile, Capacitor and opaque desktop
windows keep their existing rendering.

Every background keeps its authored colour, alpha included; the block applies
no curve of its own. `#root` itself stays transparent in the main layout: the
canvas colour is painted on the column beside the left sidebar, so the sidebar
composites against the window rather than over the canvas. Docked panel cards
sit on that canvas, whose gutters around them have to show it, so a card's fill
adds to the canvas behind it. Nested canvas layers become transparent so their
fills cannot compound toward opaque. Screens without the main layout keep the
canvas on `#root`. The composer takes its own opaque fill (the canvas colour in light
themes, the chrome fill in dark ones) and the Send/Stop disc follows it through
`--oc-composer-background`; the peeked sidebar restores an opaque sidebar fill.
Both overlay the scrolling transcript. Window and parent opacity would also
fade text and icons, so this path never changes either.
The `transparent` keyword has no authored tint. Its opaque surface fallback is
the system `Canvas` color, which follows the active theme's color scheme. The
composer pairs that fallback with `CanvasText` so a light theme cannot inherit
an opaque black fill with dark text. Numeric alpha colors keep their authored tint.

Tailwind alpha text utilities mix toward `--oc-text-backdrop`, the opaque theme
canvas color, through the root PostCSS pipeline. Only a transparent window sets
that variable; its fallback preserves existing CSS on every other runtime.
The provider makes foreground colors opaque in a rendering-only palette while
native transparency is active. It resolves the omitted Markdown italic color
as an opaque 90% foreground tint against the opaque canvas before CSS generation.
Parsing, saved themes and defaults outside this rendering path stay unchanged.
Deliberate element opacity styles remain unchanged.

### Why untinted surfaces use system colors

Making `transparent` opaque produces black, which is unreadable with a light
theme's dark foreground. `Canvas` and `CanvasText` provide a readable pair for
the active color scheme without changing authored numeric colors.

`scripts/port-opencode-theme.ts` is the maintainer's OpenCode App converter,
promoted from the personal converter that produced the `OpenCode App / …`
library. It reads an installed sibling `../opencode` checkout, using its actual
v2 UI and v1 syntax resolvers, then the shared VS Code importer. The sibling
checkout is a development prerequisite, not a shipped dependency. Run its explicit
integration suite with `bun run themes:port:opencode:test`; it needs that checkout
and is kept outside the ordinary self-contained test suite.

The command uses `--theme ID`, `--mode`, `--output`, `--list` and `--dry-run`.
The previous positional/TUI converter and its `--force` option are replaced.
Output retains the personal library's IDs and compact format. Publication skips
identical files and refuses edited files or symlinks; use a fresh output directory
to review regenerated palettes. Markdown, surfaces, text, borders, bubbles and
status/PR semantics follow the shared VS Code adaptation. Dark variants take
primary and status colors from the source theme's seeds, because derived dark v2
text tokens are pale tints that wash out buttons and status dots; light variants
keep the deep v2 text tokens. Tokens a theme authors in `v2Overrides` win over the
seeds, and an authored accent fill becomes the primary, as in OpenCode's own blue
theme. The built-in OpenCode theme is this converter's `oc-2` output. The converter adds source
metadata, the overlay and the syntax regex token without overriding adapted UI roles.

Elevated surfaces scope `--foreground` to `surface.elevatedForeground`, so neutral
children do not accidentally paint canvas text inside a popup. Opaque canvas
and secondary surfaces reset that context; code establishes its own syntax text.
Palette files are not retuned to conceal incorrect role usage.

Built-in palettes place the sidebar below the chat canvas in luminance. Fields
and elevated panels are lighter than the canvas in dark mode and darker in light
mode. Mono and Mono Plus keep their pure-black dark canvas, so their sidebars are
the exception. User-message backgrounds take on the primary's hue at their own
lightness (`tintColor`: 16% of its chroma in dark, 6% in light), so the bubble
reads as colored without becoming a brighter patch, with enough separation from
the canvas to remain visible. Mono keeps every role grayscale.
Body and secondary text retain the palette's neutral cast with distinct
contrast levels. Body text sits at about 15.4:1 on the canvas in dark palettes
and 13:1 in light ones, the level T3 Code's default chat text reaches (its
text at 90% over the canvas); OKLab lightness alone moves to reach it, so the
hue holds. A palette already above the target keeps its text. Bold text uses
the body color and keeps its emphasis through weight alone, so built-ins author
no `markdown.bold`. Catppuccin keeps its official Text.
An earlier band capped dark body text at 13.6:1 and light near 9:1, with bold a
step brighter, against after-images on near-black canvases; beside T3 Code it
read dim and the light themes read grey, so the maintainer chose T3 Code's level.
All themes tint the open session row and its header tab with the surface
foreground over the window (7% in light themes, 13% in dark themes).
`parts.sessionRow.selectedBackground` and `selectedForeground` override both,
including in state variants. The edge and activity marks stay on the row.
Built-in palettes also tint multi-selected rows. Custom themes keep their
list selection colours for multi-selection.

The following palette checks apply to built-ins.
Every built-in text role stays at 4.5:1 or more: body and secondary text on
the canvas, sidebar and elevated surfaces, and markdown links, link hover and
quote text on the canvas. `definition.test.ts` checks each palette. A colour
under the floor moves toward black or white until it reaches 4.6:1, the import
adapter's own floor, so it keeps its hue. Components draw these roles at full
strength; a quieter step mixes toward the secondary text instead of fading it.
Dark built-ins hold secondary text at about 4.75:1 on their weakest surface
(the elevated one), about 5.4 on the sidebar: in dark palettes mid greys sit
close together, and a brighter secondary colour merges with resting titles
and lifts every footer and caption. Catppuccin Mocha keeps its official Subtext 0.

Catppuccin Mocha keeps the official palette for its surfaces and revised text,
tool and interaction roles. Body, bold and italic text use Text; secondary text
uses Subtext 0. Bold and italic retain their emphasis through typography.
Elevated panels use Mantle, retaining Mocha's original recessed panel fill
rather than the lighter elevated hierarchy used by other built-ins. User-message
bubbles also use Mantle. Fenced code backgrounds use Base, matching the chat
canvas. Inline code backgrounds use Surface 0, retaining the original chip fill
and separating it from Mantle-backed tables even with the renderer's 50% alpha.
Borders use Overlay 1 with alpha; hover and pressed states use Text with alpha.
Body and secondary text retain the official contrasts rather than the softened
text targets used by adapted palettes. These exceptions are authored in the
built-in definition; the shared theme resolver and VS Code adaptation are unchanged.

Aurora is the candidate for the next default pair, drawn from the night and day
watercolours on openchamber.dev: an emerald accent (`#063e2a` in light), poppy strings
and parameters, and per-role code colours named after the pictures. Its body
text follows the shared target. Its surfaces carry faint tints (slate frame,
emerald glass on elevated surfaces in light, a sky tint on light code blocks)
at the lightness of the OpenChamber pair. Do not move these tints back toward
the shared surfaces.

OpenChamber Low Contrast is the default pair softened for people who get
migraines or eye strain from a bright text-on-black screen. It is derived from
the OpenChamber files: every colour's OKLab lightness is mapped linearly so the
canvas moves toward mid grey (dark canvas about L 0.25, light about L 0.945) and
body text lands near 8:1, the level of a community reference theme, and
chromatic colours keep 75% of their chroma. That compression would push
secondary text, links, status, PR, tool and syntax colours under the 4.5:1
floor, so each of them then moves along lightness alone to 4.6:1 on its weakest
surface (canvas, sidebar or elevated; the code background for syntax). Pure
white and black alpha overlays (hover, pressed, scrim) stay as authored, since
they tint whatever is under them. Borders keep the default pair's strength or
come out quieter; the reference theme's stronger borders were rejected, since
an outline that stands out defeats the point of the palette.

### Why low contrast is its own pair and not a setting

A contrast slider would have to rescale every theme, including custom ones,
whose authored values this module never rewrites, and the 4.5:1 floor would
need its own repair pass at runtime. A pair of built-in files is checked by
the same palette tests as every other built-in and needs no new code path.

Built-in border strength uses OpenChamber's matching light/dark palette as the
reference. Compare alpha-composited contrast on canvas, sidebar and elevated
surfaces separately for ordinary borders, hover borders, tool outlines and
dividers. Only soften roles exceeding the reference's strongest contrast across
those surfaces; retain quieter authored borders and their hue. Markdown rules
and quote borders use the divider reference. Focus and status borders keep their
own emphasis.

The VS Code adapter maps the main canvas from chat/editor, secondary layout from
sidebar/panel, and the shared elevated role from an editor-widget, dropdown or
input pair in that order. OpenChamber currently has one elevated role for fields
and floating UI, so it cannot retain different VS Code input and popup fills at
the same time. Always keep the foreground paired with the chosen source.
Selection prefers the authored list pair, then menu and editor pairs, but skips
a candidate that becomes indistinguishable from a shared canvas, sidebar or
elevated surface when another authored pair remains visible. Keep the matching
foreground. The shared adaptation pass then makes an indistinct selection visible
on the final surfaces. Pressed controls use toolbar-active, never list-selection. Input backgrounds are not hover
states, chat bubbles are not sidebars, and diagnostic colors are not search highlights.

A transparent input/widget border does not disable the app's generic borders;
use the next painted border role from the source palette. Transparent editor
diagnostic fills likewise fall back to status tints, because an editor underline
and an app alert have different background needs. Focus rings retain the authored
focus color and alpha rather than replacing its opacity with a fixed percentage.

`vscode/adapt.ts` applies the shared UI policy once, at the end of
`buildVSCodeThemeFromPalette`. File imports and live VS Code theme changes both
use it. The adapter also owns missing-role fallbacks, so the same source colors
produce the same UI palette through either route. High-contrast light and dark
palettes retain their authored contrasts; the live reader recognizes VS Code's
high-contrast body classes. Existing saved custom files are not rewritten.

Ordinary palettes retain their canvas and hue, but sidebar and elevated layers
follow the built-in hierarchy. Surface contrast stays within 1.04–1.10 where
the canvas permits it; a black canvas keeps a black sidebar. Body text is softened
to a canvas contrast ceiling of 15.4 in dark and 13 in light, with a readability
floor of 7 across shared surfaces when possible. Secondary text targets 4.6–6
in light palettes and 4.6–5.2 in dark ones.
Readability takes precedence over ceilings. Bubble text is checked after adding
the primary tint. Bold uses the body text color. Code backgrounds keep their
source lightness but take the canvas hue, so a neutral code fill does not sit as a
cold slab inside a warm theme, and stay within 1.10 of the canvas; syntax token and
diff colors retain their source values.

Borders use the matching OpenChamber role's contrast on each corresponding
surface as a baseline, including explicit tool and quote borders. Each cap allows
20% of the gap toward the role's strongest reference contrast to retain a little
more definition. The sidebar's
stronger edge is not the budget for an elevated control. Quieter authored borders remain intact. Hover
and pressed fills have their own quiet caps. Selection retains its hue with a
quiet fill capped at 1.50 on elevated surfaces, and derives readable labels from
body text rather than a harsh source selection foreground. High contrast keeps
the authored selection pair. Focus retains its source color unless effectively invisible.

An unusable button fill falls back to a visible authored link, badge or highlight
accent. Status shades may retain the source color only within the semantic hue
family: info blue or cyan, success green or olive, error red or pink-red, warning
amber or orange. PR blocked is orange,
merged purple and draft secondary text. Status fills and borders follow the final
status shade. A blue primary may share the info hue; hue rotation no longer moves
info into another semantic family.

`vscode/import.ts` owns file conversion for Settings and the maintainer CLI.
It accepts bounded JSON/JSONC with literal VS Code colors. Missing neutral roles
derive from the imported canvas, while the adapter owns UI role precedence.
General semantic selectors override general TextMate rules unless semantic
highlighting is disabled. Language-specific selectors do not become global colors.
Missing code categories inherit code text, not the default OpenChamber syntax.
`include` and external token files fail explicitly instead of guessing missing data.

The provider persists imports through `POST /api/config/themes` before adding them
to its runtime-scoped library. A successful save invalidates older reloads. Runtime
switches reject late application, and newer theme choices/imports win over an
upload in flight. The server assigns content-based IDs and atomically publishes
new files without overwrite; identical retries reuse the file. VS Code keeps the
import action unavailable because its active theme belongs to VS Code.

`vscode/catalog.ts` parses server catalog/package responses and runs resolved
package sources through the same converter. Manifest labels remain authoritative;
standalone file import humanizes lowercase slug names. The dialog keeps at most
24 search results and 40 variants, debounces searches, aborts obsolete reads, and
discards the dialog on runtime changes. Batch saves are sequential, retain each
successful theme after a sibling failure, and leave the active selection alone.
Completion has a success toast and full-opacity checked rows;
partial failures remain explicit and successful variants stay installed.

All server-loaded custom themes, including manually added JSON files, expose
deletion in the existing picker. `customThemeIds` records that source independently
of ID spelling or tags. The provider commits a
successful DELETE before removing the item, invalidates older reloads, and resets
only a selected deleted ID to its built-in mode default. Runtime generations
prevent old mutations applying even after switching away and back.

`RuntimeAPIs.themeFiles` is an optional local native picker. The web adapter exposes
it only to trusted desktop pages; browser/hosted-mobile/Capacitor use file inputs.
VS Code returns 501 for theme management routes and exposes no import controls.

On mobile, theme import uses `MobileOverlayPanel`, with actions in its footer and
the catalog body in its single shared scroller. The panel owns keyboard insets and
safe-area sizing; avoid nested viewport-height lists inside it. Search, variant
selection and pending imports stay in the same controller across layout changes.
Theme pickers use the shared Select's safe-area-aware collision padding so long
lists can scroll without reaching under the native status bar or home indicator.

The desktop import dialog explicitly renders its backdrop when nested inside Settings.
Base UI omits nested backdrops by default, so a click on the parent's backdrop
does not dismiss the child modal. Keep dismissal with the dialog primitive.

Agent identity colors are allocated by `lib/agentColors.ts` from the resolved
theme and full visible agent roster. Build retains `status.success`; the other
agents use distinct syntax colors, excluding near-duplicates of Build's color.
Primary/all-mode agents allocate before subagents. Sorting by name makes results
independent of server ordering or picker search. Reuse starts only after the
available distinct colors are exhausted; unknown historical names have a stable
syntax fallback without extending the roster.

`hooks/useAgentColors.ts` shares one resolver per immutable theme/agent-array pair
across composer menus, mobile controls and message footers. Weak keys release
obsolete snapshots. A theme or roster replacement recomputes assignments; ordinary
message renders and unrelated config changes reuse them. CSS classes and inline
labels resolve the same existing theme variables, with no separate agent palette.

`chatPalette.ts` computes the one color behind the chat text for code that must
correct contrast against it, such as extension label accents. It repeats the
layers and state order of `themeLook.ts`, so a new layer or state group goes into
both. It returns null over pictures, patterns, see-through surfaces and colors
`color.ts` cannot read; callers then keep their ordinary color. A chat in the
context panel sits on the panel's fill and never on the backdrop. The active
states come from the root attributes the stylesheet itself matches, through one
shared observer.

### Why popup glass and window fills are computed here

`transparency.ts` resolves two opaque fills per theme. `--oc-glass-surface`
tints menus, tooltips and toasts: the elevated surface in dark themes, the
canvas in light ones. A light theme whose popup text would not reach 4.5:1 on
its canvas keeps the elevated surface, since CSS alone cannot make that choice.
`--oc-chrome-fill` is the composer and modal windows: 62% of the way from the
canvas to the elevated surface in dark themes, the canvas in light ones.

Keyboard focus is neutral: `--ring` follows `--oc-focus-ring`, mixed from the
text colour, because an accent ring reads as a status. The authored
`focusRing` stays available as `--interactive-focus-ring`.

## Invariants

- Semantic compaction removes only role defaults and resolves dependent roles without each override; coincidentally equal unrelated colors remain authored values.
- Color separation measures alpha-composited perceptual hue and chroma because brightness alone cannot distinguish semantic status hues. Unmeasurable legacy CSS colors remain valid authored CSS.
- Streaming code line heights stay on the pixel grid so incremental content growth cannot accumulate fractional remainders.
- Imported font-style editions collapse to the first equivalent palette because the importer drops font style; duplicate italic or bold editions add no usable theme. Empty or unreadable VS Code colors count as unset, and language-specific TextMate rules cannot recolor every language.
