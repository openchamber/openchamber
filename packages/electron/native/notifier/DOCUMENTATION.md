# Native notifier

## Ownership

Shows OpenChamber's notifications on Windows and Linux while no OpenChamber
window runs; the server service (`../../server-service/notifier.mjs`) starts it.
While a window runs, main shows notifications itself. macOS gets its own signed
helper instead, because a notification there belongs to the app bundle that
posts it: `../notifier-macos`, `OpenChamber Notifications.app` in
`Contents/Helpers` (Swift, `LSUIElement`, bundle id `<appId>.notifications`,
shown as OpenChamber). Started with `--post`, it reads the same lines, posts
them through `UNUserNotificationCenter` and exits; a click makes macOS launch it
again without arguments, and it opens the notification's `url`. It asks for
permission on its first post, under its own bundle id. Main's own
notifications on macOS still go through Electron, so System Settings lists two
entries until they move to the helper as well.

It reads one JSON object per line on stdin (`title`, `body`, `url`, `tag`) and
takes the app's id as its only argument. A click opens `url`, an
`openchamber://session/<id>` link, so the app starts on that session.

## Invariants

- Nothing from a notification goes on the command line; it all comes over stdin.
- Linux: one helper serves every notification the service sends while it runs.
  It posts through `org.freedesktop.Notifications` as OpenChamber with the
  `openchamber` desktop entry, keeps running while any of its notifications is
  open so it can hear the click, and exits once its input closed and none is
  open, or after an hour of nothing.
- Windows: one helper per notification. It shows a toast under the app's
  AppUserModelID with protocol activation and exits, so it never has to stay
  alive for the click.
- A notification with the same tag replaces the previous one.
- Linux: the helper subscribes to the click and close signals before it reads
  its first notification, and exits with an error when it cannot.
- Packaging builds it for the target architecture (`build:notifier`, in every
  release workflow), and the Windows signing flow signs it with the app.
  Windows keeps a toast in Action Center after the helper exits only when the
  Start menu shortcut carries a toast activator CLSID next to the app id; the
  app adds it to the shortcut at startup (`windows-toast-shortcut.mjs`).

## Decisions

### Why a native helper and not a windowless Electron

Measured on macOS: a windowless Electron that shows a notification is three
processes and about 44 MB of footprint, an AppKit process about 7 MB. On Linux
this helper read 3.3 MB of RSS while its notification was open; the Windows
build is a 300 KB executable that exits right after showing the toast.

### Why Rust

It links no runtime, cross-builds for Windows from Linux, and is the first Rust
the desktop ships, ahead of the server parts the plan moves to Rust later.
