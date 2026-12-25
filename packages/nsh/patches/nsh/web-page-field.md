# The app may lay out an input of its page itself

Follows `web-page-seam.md`. An input drawn as page DOM keeps the engine's field: `field(place, report)` of
`__nsh_page` (`Player.pageField`) drives the same code as a view's input, with its input methods, native Undo,
paste, `maxLength` and inline chips. The app puts the field where it wants it (`place`, again for each field that
replaces it) and hears its events through `report` instead of the core. A paste hands over the browser's own
files.

Without a page field nothing changes. The app's half is `packages/nsh/src/web/page/components/input.ts`.

Drop this patch together with `web-page-seam.patch`.
