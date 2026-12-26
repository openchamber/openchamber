# A grant for images, video and sound alone

A `capabilities.network.http` rule may list the method `MEDIA`. It covers what an `Image`, a `Video` or a sound loads, redirects included. `fetch`, WebSockets and a request that names the method `MEDIA` itself get nothing from it.

Electron's page loads images and media from every host, while CORS keeps its scripts from reading the answers. NSH had one list for both, so showing a picture from any host meant letting the app's code read every host. The rule in `nsh.json` keeps the two apart.

- A URL with a user name or a password is refused under this rule, as Chrome refuses it in a page.
- A redirect from `https` to `http` stays refused by NSH's image loader. Electron follows it.
- The released `nsh` CLI reads the rule as an unusual method and passes it on. An engine without this patch grants nothing for it.

Run `loop engine-test nsh-core --features shader,declarations --lib access::`.
