# Links inside text for screen readers and the keyboard (GTK, macOS, test protocol)

Patch: `text-link-access.patch` (applies to the 0.9.0 crates with `series` applied; not in `series`: it goes upstream, and the chat-render proof applies it on top through `OPENCHAMBER_NSH_PATCH_WORK`).

## PR text

**Links inside text are read as links and reached with Tab on GTK and macOS**

A link in a text (a `Text` span with a press handler, Markdown links in `TextView`) is a span of its paragraph, not a view. `TextLink`'s doc says Tab reaches it after its text view and Return presses it, and the web target does that, but the native hosts don't:

- GTK exposes nothing for it: AT-SPI sees one Label with the paragraph's text, Orca users can't find or open the link, and Tab skips it.
- macOS exposes each link to VoiceOver as an `AXLink` element already, but without its URL, and Tab skips it.
- The test protocol's `accessibility` tree leaves spans out, so a test can't find a link by role.

This change:

- **nsh-core:** `text_link_stops(&AttributedText)` returns a text's links that take presses and are focus stops, in text order, with the innermost link owning each character (the web's `link_parts` rule), so every platform agrees on the order.
- **GTK:** each link of a text view gets a small proxy widget: accessible role Link named by the link's text, placed over the link's lines, offering `nsh.activate` through AT-SPI's Action interface. It joins GTK's focus chain right after its text view; while it has focus the span's node gets `FOCUSED`, `Focus` and `Blur`, Return and Space press it, Shift+F10 opens its context menu, and the text view draws a focus ring around the link's lines. Proxies follow the text by link node across relayouts. GTK 4.14 has no accessible URL property (GtkAccessibleHyperlink is 4.22), so the URL isn't exposed on GTK.
- **macOS:** the link elements report `AXURL`, Tab and Shift+Tab walk a text view's links in text order (a focused-link cursor on the text view, which stays first responder), Return and Space press, the link gets a ring in `keyboardFocusIndicatorColor`, and VoiceOver is told the focused element changed. A text with link stops is always a full view, never a leaf layer, so the key view loop sees it.
- **Test protocol:** `accessibility` lists a text's links as children with role `link`, their name and a new `href`; `role:link[Name]` reaches and presses them.

Tested: nsh-testing's headless test of the tree, Tab, Return/Space and Shift+Tab, and GTK tests of the accessibles' roles, names and bounds, the Tab order, Return/Space and `nsh.activate`, pass on Linux (155/155 nsh-testing; the GTK crate's 340 runnable tests). On macOS the crate's lib tests pass (328, including `AXURL` of each link and the focus ring over each line of a link); the native Tab/Return/VoiceOver test needs a desktop session and has not run yet.
