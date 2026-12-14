# Composer Escape to abort

The native main and mini-chat shortcut owners call this hook under `useHook`. Route Escape with `fromComposer` true only for the main composer, excluding the BTW composer. Set `composing` for an active IME and preserve the consumed-key flag from earlier handlers. Resolve the target from the focused column, and block the action while a dropdown or dialog owns focus.

The first valid Escape arms the admitted session UI store for three seconds. The second valid Escape within that window aborts the same session. Losing scope, leaving the composer or unmounting disarms this owner's prompt. A stale owner cannot clear or confirm a newer prompt for another session.

There is no co-located React test. The native shortcut dispatchers still need to route editor focus, IME state, and the abort action.
