# UI store composition

## Ownership

`../useUIStore.ts` creates the single Zustand store, attaches devtools and
persistence, and preserves the public imports used by every UI runtime.
This folder owns its state contract, initial values, persistence, context-tab
transitions, and action groups.

Action factories receive the same store's `set`, `get`, and API. Calls between
groups go through `get()` so they use the current state and actions.
`contextTabs.ts` normalizes tab identities and targets. `contextPanelState.ts`
owns directory-panel transformations and saved-panel sanitization.
`sharedPanels.ts` owns the panels that are open in every chat while folders do
not remember their own, and the way back to the remembered ones.
Neighbouring stores still own terminal state and the files view's open paths.

## Invariants

- There is one `useUIStore` instance for all action groups.
- Initial arrays, maps, templates, and keyboard preferences are created when
  the store initializer runs.
- Turn-verdict notification preferences start off, and the template editor
  tolerates a local snapshot saved before those template keys existed.
- Persistence keeps the `ui-store` key and migrates older snapshots. Version
  34 carries a saved approval prompt into the new quick-reply list, and
  version 35 resets a stored Flat list in Changes view to Tree view once.
  Version 36 lowers a stored terminal font size to 32, the largest the
  terminal draws. A context
  panel window swaps only the storage
  (`contextWindowPersistOptions`): its zone layout and tabs go to its own
  record, and it writes back only the shared fields it changed.
- State adopted from another window's save goes through `adoptWithoutSaving`
  and is not saved again; only a save this window already has waiting goes
  out, carrying the adopted state.
- The context-panel actions listed in `lib/contextWindow/routing.ts` are
  wrapped when the store is composed; while the main window's panel is in a
  window of its own, they run there.
- Context-tab actions retain their terminal and files-view side effects.
- A file opened from a pinned chat belongs to the visible panel. Its
  `targetDirectory` scopes selection and file operations to the chat's
  workspace. Other panels can share that workspace's open path.
- Browser tab IDs share one module-level sequence across user and agent tabs.
- Consumers continue to import the store, public types, constants, and helpers
  from `../useUIStore.ts`.

## Decisions

### Why action groups share the store

Each group needs current values from other groups, and callers subscribe to
the existing combined state. Separate Zustand stores would change subscription
and persistence behavior, so these modules only compose the original store.

### Why sharing panels keeps a copy of every folder's panels

While panels are shared, each folder's entry in `contextPanelByDirectory` is
rewritten as it comes on screen, and entries past the limit of 20 are evicted.
`sharedContextPanels.remembered` therefore holds the entries as they were when
the setting was turned off, with the placement they were shown under. Turning
it back on reopens those panels over the current tabs, bringing back the exact
tab (a preview file as a pinned one, beside the newer preview); a folder first visited
in between keeps what it shows. A list of open modes per folder was rejected,
because it could not bring back the tabs of an evicted folder. Restored
entries are touched, so they are not the first to be evicted afterwards.

`sharedContextPanels.open` keeps the last opened panel at the end, one per
zone; a panel moved by hand counts as opened, since it is the one on screen in
its new zone. `showSharedContextPanels` changes one zone per store update,
because the fit watcher makes room for one opening side at a time and would
otherwise close both.

`sharedPanelsFollowedChat` tells a panel the move to a chat brought from one
the user opened. A panel normally takes the cursor when it opens, and the
terminal again once its shell connects. After a move, `messageBoxKeepsFocus`
makes both leave a cursor that is in the message box there. Checking the
cursor alone was rejected: opening the terminal by shortcut from the message
box must still move the cursor into it.

### Why the zone return stack is transient and opt-in on close

`contextZoneReturnStack` records per-zone navigation history only in memory,
never in `ui-store` persistence, so a restart never reopens an old panel when
dismissing a current one. Programmatic jumps (`openContextPanelTab`,
`openTrackerItem`) push the zone's active surface while explicit rail switches
(`openContextSurface`) and plain `closeContextZone` calls clear the stack; only
the panel header close action passes `returnToPrevious: true`, so layout
displacement and shortcuts always close the zone immediately.

### Why Changes view keeps a marker beside the mode

Flat list used to be the stored default while the wide Git panel always showed
a tree, so a stored `flat` says nothing about what the user chose.
`gitChangesViewModeExplicit` is absent in data from before the reset, `false`
after it and `true` once the user picks a view. Its absence is what lets the
reset run once and leave a later pick of Flat list alone. The phone's list has
always followed the mode and was flat by default, so `phoneChangesViewMode`
shows Tree view there only for an explicit pick, and Settings on the phone
shows the same value. A separate setting per surface was rejected because one
pick has always applied everywhere.
