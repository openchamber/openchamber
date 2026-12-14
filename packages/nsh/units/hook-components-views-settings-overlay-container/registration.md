# Settings overlay container

`src/ported/components/views/settingsOverlayContainer.ts` keeps the same store and nullable `container` field, with a native `ViewRef` in place of an `HTMLElement`.

The host switcher's `useOpenRemoteInstancesSettings` path can set the ref of the covering screen before requesting Settings. `settings-window` uses it to select where Settings belongs in the native overlay hierarchy and clears it after close. `ViewRef` carries the owner's identity; it cannot act as a DOM portal target. The host should use the native dialog's stacking order when it does not need a separate owner.

There is no standalone store test. The React consumer tests cover where the dialog actually mounts and the ref being cleared at close. That integration belongs in `settings-window` and `desktop-host-switcher`, where native dialog placement can be asserted.
