# Window blur helper

## Ownership

Gives OpenChamber's transparent windows a blurred desktop behind them on
Wayland compositors that support `ext-background-effect-v1`, such as COSMIC.
The app connects to this process as if it were the compositor. The helper
forwards everything and adds one blur region per window.
`../../linux-window-blur.mjs` starts it and `../../early-startup.mjs` decides
when; the window styling is the Acrylic one in `packages/ui`.

- `probe` prints `supported` and exits 0 when the compositor can blur,
  otherwise exits 1.
- `serve` makes the same check, prints the display name the app has to
  connect to, and runs until its stdin closes. Exit code 1 before that line
  means no blur; every other early exit is a failure.

`../../scripts/build-notifier.mjs` builds it together with the notifier, so
every workflow that builds one ships both.

## Invariants

- `serve` runs only while the window transparency setting was on at launch.
- The helper outlives every window: the app loses its connection, and with it
  the whole app, when the helper stops. It ignores the signals a terminal or a
  session stop sends to both, and ends when the app's end of stdin closes.
- `probe` works through a running `serve`: the app connects only after that
  proved the helper carries a connection.
- `serve` is two processes: the proxy, and a watcher that waits for it and logs
  a death by signal. The app cannot log that itself, because Chromium exits as
  soon as its display is gone. Killing the watcher ends the proxy too.
- stderr is the app's `main.log`, so only warnings and errors go there.
- Only toplevel windows whose geometry starts at 0,0 get a region. An offset
  means the app draws a shadow around the window. Those windows (Mini Chat,
  native dialogs) are opaque.
- The blur object goes away before the surface it belongs to.
- The app's `WAYLAND_DISPLAY` points at the helper only until the app has
  connected. Terminals and programs started from OpenChamber use the
  compositor directly.

## Decisions

### Why a proxy and not a call from the app

Electron 45 has no API for the protocol, and `getNativeWindowHandle()` does not
return the `wl_surface` a native addon would need. Chromium also links
libwayland statically, so a preloaded library cannot step in. Once Electron
exposes background blur on Linux, this helper can go.

### Why the app starts the helper and not the other way round

A wrapper that launches the app would have to follow the AppImage mount, the
updater's restart and the single-instance lock. `entry.mjs` runs before
Chromium connects to the display, so changing `WAYLAND_DISPLAY` there is
enough.

### Why `wl-proxy` and not a hand-written forwarder

The app passes file descriptors and object ids for every protocol it uses, and
a new object has to be inserted into that stream without breaking the ids.
`wl-proxy` does this for all protocols. A global it does not know is hidden
from the app, so its version follows new protocols Chromium starts to need.
