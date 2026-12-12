# Keep browser desktop exports stable across native gates

The browser configures `nsh/desktop.isAvailable` as `false` and supplies a
`currentWindow()` stub that throws. A late native registry update could write
`true` into the same namespace. The published app's live facade then exposed
`true` alongside the throwing stub.

Mark the desktop exports supplied by the browser as browser-owned. Native
registrations can still add other exports to the same namespace, including
exports imported through a live facade. The browser always supplies its desktop
API, including when the native registry has no desktop exports at startup.

The registry also backs browser overrides on `nsh` (component wrappers and
`nextTick`), `nsh/base` (`Input`), `nsh/mobile` (`isAvailable` and
`InputAccessoryView`) and `process` (`nextTick`). These share the same
overwrite mechanism if a later gate registers the same name. No second
availability collision was reproduced. The `nsh/android` and `nsh/ios` facades
use separate browser namespaces, so a refresh does not mutate their flags.

The Node runtime test loads the shipped bootstrap and the generated desktop
facade, sends a late registry event and checks that the live imports still
report no window support while a new native export becomes available.
