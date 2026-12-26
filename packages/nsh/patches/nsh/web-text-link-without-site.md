# Relative links of a text in an app with no site

A chat answer can link to a file, as in `[the client](src/api/client.ts)`. The
browser engine drew such a link as an `a` and resolved it against the page. A
click with Cmd or Ctrl then went to the browser, which opened a page that does
not exist, and the app never heard of the press.

Without `baseURL` the app has no site, so a relative address is now the app's
to route, as `#anchor` and unknown schemes already are: the link is a span and
its press reaches `onLinkPress` with the held keys. Full web, mail and phone
addresses stay `a` elements. An app with `baseURL` is unchanged.

Test: `nsh.test.mjs`, "a link of text is an a for web pages, paths of the site,
mail and phone".
