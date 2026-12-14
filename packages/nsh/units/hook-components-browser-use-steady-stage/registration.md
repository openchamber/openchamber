# Steady browser stage

`browser-pane` should call this port under `useHook`, passing the latest stage size from `onLayout` and a stable adapter for the native panel animation and drag lifecycle. The adapter reports a zone width for a side panel and `null` for a bottom panel or absent zone. It owns dispatch and cancellation of settle callbacks.

Use `stageSize` for settled measurements and apply `pageWidth` to the free-width page. A null width means fill the stage unless the pane specifies a device viewport. Native page width is declarative rather than assigned to a DOM style. The four original arithmetic cases are mapped to native assertions; the browser pane still needs to wire and verify the layout adapter.
