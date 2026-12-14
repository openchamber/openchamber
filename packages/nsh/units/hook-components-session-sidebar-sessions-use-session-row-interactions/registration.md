# Session row interactions

`session-node-item` calls this hook under `useHook`. A background hit is a press routed to the row rather than a nested control. Pass `fromRowBackground` for such hits only. Pointer input supplies the kind, button, and modifiers. The host's `holdRowPosition` preserves the current row's position during navigation instead of measuring an event's DOM target.

Range selection uses the admitted multi-select store. `getRowOrder` supplies the ordered registry and flattened descendant IDs at press time; `getVisibleSessionIds` replaces the DOM fallback for lists without a registry. Side-panel opening, read toggling, renderability checks, and both prefetch operations stay with the host. Omitted effects do nothing.

There is no co-located React hook test. Integration still needs to connect these event and effect inputs to the native session row.
