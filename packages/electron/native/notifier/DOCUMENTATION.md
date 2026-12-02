# Native notifier

## Ownership

Shows OpenChamber's notifications on Windows and Linux while no OpenChamber
window runs; the server service (`../../server-service/notifier.mjs`) starts it.
While a window runs, main shows notifications itself. macOS gets its own signed
helper instead, because a notification there belongs to the app bundle that
posts it: `../notifier-macos`, `OpenChamber Notifications.app` in
`Contents/Helpers` (Swift, `LSUIElement`, bundle id `<appId>.notifications`,
shown as OpenChamber). On macOS the packaged app's own notifications go through
it as well, with a window open, so System Settings lists one OpenChamber entry;
a development build keeps Electron's. Started with `--post`, it reads the same
lines, posts them through `UNUserNotificationCenter` and exits; a click makes
macOS launch it again without arguments, and it opens the notification's `url`
in the app it is bundled in, never in another copy that registered the same
scheme (a canary next to the stable app, a test build). Started with
`--remove`, it reads session ids, one per line, and removes the delivered
notifications grouped under them (`thread`). Permission belongs to its own
bundle id, and macOS asks for it once. Main starts it with `--authorize` while
notifications are on and someone is at the app: for a window already focused
when main loads (the splash comes first), when a window gains or loses focus,
and on quit (the helper outlives the app and keeps the request on screen). So
the request appears in front of the person, also after a start at login or
when notifications were turned on after launch, and it stops once macOS
answered.
It prints `authorized`, `denied` or `unavailable` (macOS refused to ask) and
main logs anything but `authorized`. A post asks too when nothing was decided
yet. Both wait for the answer and nothing stops them on quit: a request the
helper gave up on counts as a refusal. It runs as an accessory app, as `LSUIElement` declares,
not a background-only one, which macOS may refuse the request.

On macOS main starts the helper for one notification or removal at a time, so
clearing a session never races a notification posted just before or after it.

It reads one JSON object per line on stdin (`title`, `body`, `url`, `tag`,
`id`, `thread`, `sound`) and takes the app's id as its only argument on Windows and
Linux. A click opens `url`:

- `openchamber://session/<id>` from the service without a window, so the app
  starts on that session;
- `openchamber://notification/<id>` for everything else. Main keeps the click
  of each notification it showed under that id and runs it, the same click an
  Electron notification runs (a session, a pull request, another host's
  window). A click runs at once, also with only Mini Chat open. A session
  notification also names its session and host in the link, so a click after
  the app restarted still opens the session. For a pull request the service
  showed without a window, the service
  keeps the target under the id and hands it to main over the control channel
  when the click starts the app. A link carries no address, so a web page
  cannot make the app open one.

Main removes a session's delivered notifications when the session is viewed,
only for sessions it or the service notified, so viewing a session does not
start the helper.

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
