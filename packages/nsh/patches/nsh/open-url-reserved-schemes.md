# Schemes that never open, and links that ask first

An app with `"openUrl": true` could open any scheme but seven. An address in a
text the app did not write could then start a system tool (`ms-msdt:`,
`ms-officecmd:`), sign in to a stranger's server (`smb:`,
`cifs:`), place a call or
reach the app's own scheme.

`check_url` now refuses every scheme OpenChamber reserves
(`packages/sdk/src/external-addresses.ts`) besides its own. It stands in front
of every open, the app's `openUrl` included. `tests/host/open-url.test.tsx`
fails when a reserved scheme is missing here.

`Link`, `TextView` and rich text open an address on a press without the app.
They now do so only for `http`, `https` and `mailto`. Any other app's address is
reported (`onOpen`, `onLinkPress`), and the app opens it with `openUrl` after it
asked. Such an address is also no `href` on a page and no terminal hyperlink,
because the browser and the terminal follow those by themselves.

Tests: `open_url.rs` in `nsh-core`, `tests/base/link.rs` in `nsh-base`,
`nsh.test.mjs`, "a link of text is an a for web pages, paths of the site and
mail".
