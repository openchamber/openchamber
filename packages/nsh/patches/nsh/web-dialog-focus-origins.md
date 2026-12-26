# web: a dialog that opens with nothing focused still gives the focus somewhere

A modal or alert that opened while nothing had the keyboard focus gave it back to nothing. The browser then went on from where the dialog was, at the end of the page, so the next Tab left the page. In OpenChamber: press on plain text in Scheduled tasks, open Settings with its shortcut, close it with Escape, press Tab.

React's dialogs (Base UI, `FloatingFocusManager`) remember the last 20 controls dialogs were opened from. A dialog with no origin of its own gives the focus to the newest of them that is still in the page. The engine now does the same (`focusBeforeDialog`, `focusAfterDialog`), held as weak references. A control of a dialog that is leaving does not count. With none left, nothing has the focus and Tab starts at the top of the page. Nothing moves when the app put the focus elsewhere while the dialog was open, or when a dialog still open keeps the control out of reach. After a touch the earlier controls are not used: the panels of React on a phone never do, and a text field among them would bring up the keyboard.

Run `node --test crates/nsh-platform-web/web/nsh.test.mjs` on the materialized engine ("closing a modal opened from another gives the focus back to what opened it in that one").
