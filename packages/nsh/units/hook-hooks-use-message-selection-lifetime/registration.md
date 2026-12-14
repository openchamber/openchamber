# Message selection lifetime

The chat column calls `useEndMessageSelectionOnLeave` under `useHook`. `message-selection-bar` calls `useMessageSelectionEscape` while its selection is displayed. Both receive the same stable owner callback that ends selection for the supplied session only.

Escape uses the native keymap and gives focused controls precedence. Pass `escapeBlocked` while a dropdown or dialog is open, or an IME composition is active; this removes the binding so the owner of that surface can handle Escape. With no selection callback, neither hook changes state or binds a key. The column's cleanup uses the session it was registered for, even if another session has since become active.

There is no co-located React test. The native column and bar still need to wire the shared selection owner and the transient Escape guards.
