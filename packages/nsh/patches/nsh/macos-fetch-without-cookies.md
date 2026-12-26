# macOS: the app's own requests keep and send no cookies

`fetch` ran on `NSURLSession`'s default configuration, whose cookie storage is shared by the process and saved to disk. A cookie belongs to a host whatever its port, and every SSH tunnel of OpenChamber is a port of 127.0.0.1. The session cookie that one server set at sign-in went to the next server, or to any program, that answered on another port. Linux and Windows have no cookie storage in `fetch`.

- **`fetch`**: its sessions have no cookie storage. An app that sets a `Cookie` header itself still sends it.
- **Images** load through the shared session. Their requests and the redirects of them no longer use its cookies.
- **Video and audio**: AVFoundation has no option for this, and each has a player of its own. Before the first of them opens, the shared storage is emptied and accepts no more cookies. That also removes what an earlier build saved there.
- **Web views** keep cookies in WebKit's own storage and do not change.

Seen in the packaged app, 25 December 2026: after an SSH machine was pointed to another command and port, `/health`, `/api/version` and `/auth/session` carried a cookie, a token or a password before anyone signed in. The test did not record which; the code sends no saved token there.

`a_download_sends_and_keeps_no_cookies` in `image.rs` covers images and the emptied storage. It needs a Mac, and the build server is Linux: run `cargo test -p nsh-platform-macos --lib a_download_sends` there after changing this patch. `tools/desktop/ssh-switch.mjs` counts cookies in what the packaged app sends, an image with a redirect among it.
