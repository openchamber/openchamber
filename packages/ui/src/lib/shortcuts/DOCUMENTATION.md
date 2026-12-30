# Registration boundary

Application commands use `useKeybind(actionId, handler)` or `useKeybinds(bindings)`. Both accept only action IDs derived from `SHORTCUT_SCHEMA` and the `panel_tab:` IDs of panel tabs. Batch registration also rejects undeclared keys in prebuilt objects, including objects that mix valid and misspelled IDs. Both hooks use the shared `shortcutRegistry`, so components never receive a registry. Registrations for one action ID are asked in the order they were made: the first one handles the key, and when it returns `false` the next one is asked. Several retained surfaces can therefore register one contextual command (`find_in_file` in Files, Changes and the walkthrough), each declining while it does not own the key. A component-local interaction, such as editor navigation or an open menu, remains local event handling rather than a registered application command.

Do not add a component-level `window` or `document` keydown listener for an application command. Declare the action in `config.ts`, then register its handler near the state or UI it owns. This keeps definitions and dispatch centralized without lifting component state or passing callbacks through unrelated components.

# Schema contract

`config.ts` is the declaration-only source for application commands. It organizes entries into `session`, `models`, `panels`, `panelTabs`, `navigation`, and `application` groups, then explicitly concatenates them into `SHORTCUT_SCHEMA`. Every entry declares an ID, default binding, and whether users can customize it. Customizable entries also declare their Settings translation key, so Settings must not maintain an action-ID switch or English fallback labels. The `panelTabs` group is the exception: `useShortcutActionLabel` names those rows after the tab they open, and their `settingsLabelKey` serves Help and searches without a tab list. The i18n tests fail when a customizable entry's label is missing from the English dictionary, and the locale parity test fails when another locale lacks it.

Palette commands name their shortcut by schema ID (`shortcutId` is typed as `ShortcutActionId`), so a misspelled ID fails type-check instead of silently showing no shortcut. A command's handler still registers beside its owner; the schema does not hold handlers, so a new command is complete only once its handler exists.

Commands that also have a palette entry share one function with that entry (`lib/paletteCommands.ts`), and `hooks/usePaletteShortcuts.ts` registers their handlers from `MainLayout`. The palette itself loads on demand, so a handler registered inside it would not exist until the first time it opened.

These commands are a web and desktop feature, and each runtime's root sets the boundary:

- Web and desktop (Electron) mount `MainLayout`, so the palette handlers and the Shortcuts settings page both exist.
- The separate Tools window mounts `ContextWindowLayout`, which registers only `usePanelPaletteShortcuts` from the same file: `find_in_files`, `show_context_usage`, `open_notes` and `open_todos`. The other palette commands open screens only the main window has, so registering the whole `usePaletteShortcuts` there would take keys and show nothing.
- VS Code mounts `VSCodeApp` and `VSCodeLayout` and never imports `MainLayout` or `CommandPalette`, so the hook and `paletteCommands.ts` stay out of that bundle and the Shortcuts page is unavailable. `SessionSidebar` is shared, and its display handlers decline in VS Code.
- Hosted mobile and Capacitor mount `MobileApp` through `renderMobileApp`, with no `MainLayout` and no Shortcuts page. Their `SessionSidebar` registers its handlers, and the palette commands do not exist there.

Configuration must not contain lookup functions, override resolution, event matching, registry state, or runtime handlers. Those concerns belong to the owning modules below. Keeping configuration declarative makes the complete shortcut inventory reviewable without reading execution code.

The `desktop` group is the one exception to the Settings-order rule: it holds OS-level commands registered with the operating system by the desktop shell instead of being dispatched in-app. Its entries are unassigned by default, never render in the Settings shortcut list, and still take part in conflict checks — the settings page feeds the active desktop combo into the recorder as a conflict source, and replacing it releases the desktop setting rather than an override. `mini_chat_global` and `quake_mode_global` are the current entries. Releasing Mini Chat clears its setting, which has no default. Releasing Quake Mode stores the unassigned value, because a cleared Quake setting falls back to its default ``Ctrl+` `` and would take the combo back.

Component interaction keys that are not application commands, such as list navigation or text editing, do not belong in the schema. Contextual application commands do belong there; `save_file`, `find_in_file` and the permission replies are examples.

### Why Overview stays in the schema while the server disables it

Settings, Settings search and Help use the server's Overview flag to decide whether to show the shortcut. Disabling Overview closes its recorder and discards the unsaved edit. A saved binding stays in the override map, so it works again when the feature returns, but its handler is unregistered while Overview is off: its keys pass through, and a pending Overview sequence is dropped because the dispatcher clears a prefix no registered sequence still starts with. The hidden binding still counts as a conflict in the recorder. An exact conflict and a prefix conflict (`hidden-prefix`) with it both show the replacement warning naming Overview, and Confirm takes the keys and unassigns Overview; Cancel keeps it. A prefix conflict with a visible action stays blocked, because the user can edit that row instead.

# Panel tab shortcuts

Every tab of the context panel rail has one shortcut, listed under Right panel tabs in Settings by the tab's own name. Tabs come and go with extensions, so most of these actions are not in the schema: `panelTabs.ts` derives `panel_tab:<surface id>` (`panel_tab:editor`, `panel_tab:plugin:incidents`) from the surface registry. They have no default binding.

- Five schema actions in the `panelTabs` group already belong to a tab and stay its only shortcut: `show_context_usage`, `open_git_panel`, `toggle_terminal`, `open_notes` and `open_todos`. The last two open two views of Project knowledge. `panelTabOfAction` rejects a `panel_tab:` ID for such a tab.
- A press opens the tab and the next one closes it (`openContextSurface`). The command palette's Show Context Usage only opens.
- The binding belongs to the surface ID, so the rail's order does not matter and a tab hidden from the rail still opens. A tab that Settings does not list (extension off or removed) has no handler, so its keys pass through. A listed tab that is not available here (extension limited to another folder, no side chat) declines: a single chord passes through, while a sequence still takes its first chord.
- While the panel is in its own window, this window does not know that window's tabs. Side chat and Tracker keys are then forwarded without a check. `openContextSurface` in the panel window ignores them when no side chat is open there, or no tracker item and every account was checked and none is connected. Until that check, a key pressed while the window starts opens the Tracker.
- Only a saved override can give one of these actions a key, so conflict checks read the override map and need no list of installed extensions. A disabled or removed extension keeps its binding. Such a binding is a hidden conflict, as with Overview below: the recorder names every such binding and Confirm takes all their keys.
- Settings rows and Settings search come from `hooks/usePanelTabShortcuts.ts`, which lists extensions of every folder.
- `open_git_panel` is a native menu key on desktop. `withoutMenu` also offers it in the web app, unassigned there because browsers use its default.
- An extension's page is a sandboxed frame that keeps its key presses, so while it has focus no in-app shortcut works, its own tab's included. In a focused terminal only the terminal's listed shortcuts work.

# Module roles

- `index.ts` is the only public import surface, exposed as `@/lib/shortcuts`.
- `config.ts` owns grouped declarations and the final `SHORTCUT_SCHEMA`.
- `panelTabs.ts` maps panel tabs to their actions and derives the actions of tabs the schema does not declare.
- `schema.ts` derives action and category types and provides schema lookup and effective binding resolution.
- `bindings.ts` owns chord parsing, normalization, display, browser-risk checks, and conflict rules.
- `registry.ts` owns the active handler for each action ID and stack-safe temporary suspension of all application handlers.
- `dispatcher.ts` resolves current bindings and turns keyboard events into registered command calls.
- `useKeybind.ts` ties registrations to React component lifetimes while keeping handlers current without re-registering after every render.
- Runtime hooks install one dispatcher listener for their window. The main application and Mini Chat have separate windows but use the same contracts. Focus-routed composer actions register once in each runtime hook and dispatch through the focused composer's DOM-scoped route, so the event target selects the owning composer independently of mount order.

# Binding rules

Bindings remain persisted as `Record<string, string>`. Each binding has one chord or at most two space-separated chords, such as `mod+k p`. `mod` is the platform-neutral primary modifier (Command on macOS, Control elsewhere), while `alt` is the platform-neutral alternate modifier (Option on macOS, Alt elsewhere); `command`, `cmd`, `meta`, and `option` are accepted input aliases but normalize to those canonical tokens. `normalizeCombo`, `parseShortcut`, `formatShortcutForDisplay`, and `getShortcutConflict` provide the shared parsing and validation behavior. Display formatting uses macOS keyboard symbols (`⌘`, `⌥`, `⌃`, `⇧`) on macOS and named modifiers (`Ctrl`, `Alt`, `Shift`) elsewhere, including tooltip and accessible text consumers. A single chord conflicts with a sequence sharing its first chord; sibling sequences are valid.

The default layout follows three modes: single chords for everyday actions, the `mod+k` leader for open/go actions (`mod+k p`, `mod+k g`, `mod+k l`, `mod+k t`, `mod+k n`, `mod+k i`, `mod+k h`), and held digit prefixes — held `mod` + digit switches header session tabs, held `mod+alt` + digit switches context panel surfaces. Most schema actions ship with a default binding; user-assignable commands that stay off until assigned use `UNASSIGNED_SHORTCUT`. A palette entry with no `shortcutId`, such as a context surface, has no schema action and the palette invokes its owning module directly. Single-chord handlers still get the first chance at a leader's chord; returning `false` lets the dispatcher arm the sequence.

The internal `switch_tab_*` bindings remain available to mobile handlers. Desktop numeric context-surface switching is resolved by the configurable `switch_context_surface` prefix before normal dispatcher matching and falls through on mobile.

Both digit prefixes work from editable targets when Cmd or Ctrl is held, including the chat composer. Custom prefixes without Cmd/Ctrl and AltGraph combinations yield to text input in inputs, textareas, selects, and contenteditable elements. Both digit shortcuts also yield during IME composition.

The settings recorder captures up to two chords with at most three simultaneous physical keys per chord and checks the complete schema, not only customizable actions. A `maxChords` option lowers the cap; the desktop global-shortcut recorder passes `1`, because an OS-level global shortcut takes a single chord. A digit-prefix action also records a single chord: a key pressed in the 3000ms after its prefix, such as the digit tried with it, is ignored, and a bare Backspace removes the prefix at once. After the first chord it waits up to 3000ms for a second; conflict and browser-risk feedback appears only when the second chord, timeout, Confirm, or a Backspace removal that leaves one chord settles the recording. It keeps the recording local until the user clicks Confirm. For an exact customizable conflict, the warning must be visible before Confirm replaces the previous assignment. The recorder blocks prefix conflicts with visible actions. Internal bindings are authoritative: persisted overrides cannot change or unassign them, and recorder conflicts with them cannot be replaced.

Find by key on the Shortcuts page records chords the same way, with Backspace as a recordable key so `mod+k backspace` and `mod+backspace` can be found. Its clear control and an unmodified Escape empty the filter. A sequence row also matches its second key pressed with the leader's modifiers still held, as dispatch does, and a digit-prefix row matches its prefix plus a digit that action accepts (`shortcutMatchesRecordedCombo`). While the field records and holds focus it suspends the shared registry; blur, leaving the mode and unmount release it.

`add_selection_to_chat` is contextual. A visible text-selection toolbar publishes its Add to chat and dismiss actions, suspends the shared application registry, and clears both synchronously when hidden or unmounted. The main application route also gates directly on active toolbar ownership before global dispatch, so unrelated shortcuts cannot escape the scoped interaction even if runtime bundling isolates registry state. The newest visible toolbar owns a dedicated scoped dispatcher; it ignores IME composition, stops IME Escape before the global Escape route without preventing its native default, handles non-IME Escape and the configured Add to chat binding (including a two-chord binding), and lets native input continue for unrelated keys. Without a toolbar, the application handler captures focused CodeMirror, text-control, or DOM selections outside the composer. If no usable selection remains, it returns `false` without moving focus so the chord can instead become a configured sequence leader. The Electron menu action still focuses the composer with no selection. Opening, closing, or replacing a toolbar invalidates any pending scoped or global prefix.

### Why an unidentified key uses the physical code

Chromium on Linux can report `Unidentified` for Ctrl+backtick while still sending `Backquote` as the code. Recording and matching use the same physical key mapping in that case. A stored `mod+unidentified` has lost the physical code, so the user must record it again.

# Native menu shortcuts

Entries with `nativeMenu` are keys of the desktop app menu. `useMenuActions` sends their effective combos to the main process, which rebuilds the menu with those accelerators (`packages/electron/menu-shortcuts.mjs`). In the web app, the terminal capture route also handles the three zoom bindings while the terminal has focus; elsewhere browser zoom remains unchanged. Desktop, VS Code and the mobile surfaces (hosted mobile and the Capacitor app) do not use that route for zoom. The platform check keeps native menu keys out of Settings, Help and conflict checks where that menu item does not exist, and the recorder limits them to one chord the menu can show: a mapped key with a modifier other than Shift. `abort_run` stays out of Settings because stopping is a double Escape from the composer, a gesture the recorder cannot express.

### Why the menu keeps the accelerators and not the renderer

A renderer handler would stop working wherever the page does not get the key: a focused terminal, the in-app browser, an extension frame, a Mini Chat window, a hung page. Native accelerators work from all of these, and rebuilding the menu keeps its displayed hint equal to the binding.

# Dispatching

`ShortcutDispatcher` is DOM-independent. It invokes only currently registered handlers, resolves bindings when dispatching, and holds an active sequence prefix for 3000ms. The application keydown route clears that prefix on window blur and consumes Escape only when it cancels a prefix. A handler returns `false` to leave the completed binding unconsumed. When a sequence prefix is active, only its second key is dispatched during window capture so local input handlers cannot block it. A plain second key typed in another editable cancels the prefix, unless the field the leader was pressed in is gone (a closing palette gave focus back). Pressing an editable with the pointer cancels it too. The second key also matches with the leader's modifiers still held, so Ctrl+K then Ctrl+B completes `mod+k b` while an exact second chord wins; an exact second key remains eligible during IME composition and is prevented when handled, while an IME mismatch clears the prefix and retains normal composition input. Normal application shortcuts remain window-bubble listeners.

`shortcutRegistry.suspend()` disables all application handlers and returns an idempotent cleanup. Suspensions nest; handlers resume only after the final cleanup. Starting or ending a suspension invalidates every pending global dispatcher prefix, so stale second keys and Escape cannot consume it. Interaction surfaces that need shortcuts while suspended must own a dedicated scoped dispatcher and process it before the global route.

Shared `DropdownMenu` and `Select` can opt into this boundary with `disableGlobalShortcuts`; they suspend while open for both controlled and uncontrolled popups and resume on close or unmount. Exact `Ctrl+N` and `Ctrl+P` chords are translated to menu navigation even when the native event reports IME composition; no other composing key is intercepted. Window capture stops an IME Escape before Base UI's document-level dismiss listener without preventing the native IME action. Controlled draft project and worktree pickers close on non-IME Escape from either the trigger or portaled popup.

Terminal capture, Escape abort priming, and the shifted reverse-agent chord are input-boundary exceptions. They preserve their target-specific semantics and invoke the registered application handler rather than duplicating command behavior. Permission replies are the fourth: each pending request matches its `singleChord` bindings in a window capture listener, ahead of the composer, which takes the default Alt+Enter as a new line.

The built-in terminal dispatches Add selection to chat in capture with a dispatcher restricted to that action. It shares the application registry and suspension rules. Terminal input never arms unrelated commands that share its leader, and the leader needs an attachable selection before it can take a key from the shell. The terminal must still have a selection when the second chord arrives.

Escape abort priming listens in the window bubble phase and only counts an Escape whose target is a chat composer editor (`[data-chat-input="true"]`) and that nothing prevented first. Escape from anywhere else, an Escape the composer spent on its own state (a picker, shell mode, the expanded input, a selection), IME composition, an open dropdown, or an open overlay clears the priming. `[data-btw-composer="true"]` owns Escape instead of main-session abort priming.

A key the application route leaves unhandled, a paste, and the window regaining focus go through the composer input redirect (`components/chat/composer/editor/inputRedirect.ts`) last, so text typed with nothing focused lands in a chat composer. It never takes a key a shortcut or sequence consumed.
While active, main and Mini Chat model/effort shortcuts yield; main agent,
expansion and dictation shortcuts also yield. Footer unmounting alone cannot
disable these global registrations or protect the parent composer's selection.

Local key handling remains appropriate for text editing, IME composition, menu and list navigation, dialog confirmation, terminal input, and other interactions that do not represent configurable application commands. The settings recorder treats Enter and Escape as recordable keys; only its explicit Confirm and Cancel buttons apply or discard a recording. A bare Backspace (no modifiers) removes the last recorded chord, in one-chord and two-chord recorders alike, except in the 3000ms wait after a first chord, where it records as the second key, so `mod+k backspace` can be entered. The chord left after a removal counts as finished, so Backspace twice clears a two-chord recording, and the next key starts a new one. Backspace with any modifier always records, as `mod+backspace` and `alt+backspace` need.

# Adding shortcuts

1. Add the command to the matching group in `config.ts`. Use a stable action ID and a normalized default binding, or `UNASSIGNED_SHORTCUT` when the command stays off until the user assigns it. Keep sequences to at most two chords.
2. Mark the command `customizable: true` only when it should appear in Settings. Add its `settingsLabelKey` and provide that key in every locale in the same change.
3. Register the handler with `useKeybind` or `useKeybinds` near the state or UI that owns the behavior. Do not pass shortcut callbacks through unrelated components or move local UI state into a global store.
4. Return `false` when the mounted handler is not applicable in the current runtime or focus context. This lets another registration of the same action, or another command sharing the binding or prefix, continue dispatching.
5. Add or update schema, binding, registry, or dispatcher tests for the changed contract. Update Help Dialog metadata when the command should be discoverable there.

# Best practices

- Import production APIs only from `@/lib/shortcuts`; deep imports are reserved for files and tests inside this module.
- Keep `config.ts` declarative and grouped. Do not add helpers there for querying state or executing behavior.
- Every application command must appear exactly once in `SHORTCUT_SCHEMA`, including internal and debug commands. Panel tabs are the exception (*Panel tab shortcuts*). Component-only editing and navigation keys stay local and out of the schema.
- Avoid exact default-binding conflicts. When runtime-exclusive commands intentionally share one, document the reason beside both declarations and make each handler return `false` outside its runtime.
- Persist bindings as normalized strings. Never change the `Record<string, string>` override contract without an explicit migration and compatibility tests.
- Preserve the two-chord maximum in configuration, recording UI, parsing, conflict detection, display, and tests.

## Invariants

- A leader remembers its arming target so an unmodified completion in another editable field remains typing. Normalized bindings cache by string because every keydown resolves the same small profile repeatedly.
- Layout-produced Latin keys retain their meaning, while non-Latin layouts and macOS Option substitutions match physical codes; digit selection uses the physical code as well. Browser-risk checks include every chord because a dangerous second chord can close the tab too.
- Default bindings avoid browser reload, Open File and macOS screenshot chords, and the composer's Control+B movement. Bare digit prefixes participate in conflict checks as prefixes; native-menu accelerators remain single chords with a non-Shift modifier.
