# web-press-moves-focus

A mouse press on a page moves the keyboard focus as a browser does: to the nearest Tab stop around what was pressed. A press outside every stop takes the focus from the stop that had it.

The page prevents the browser's own focus change on a mouse press, because that also starts a text selection. It only blurred a text field. A pressed button therefore never had the focus: Space and Enter did not repeat it, Tab started from the beginning, and a dialog it opened had nothing to give the focus back to on close.

Selectable text keeps the browser's own press, which starts the selection and focuses the stop around the text. That stop hears `onFocus` too. The transcript binds Alt+Up and Alt+Down while its list has the focus.

What stays:

- A press inside a `focusable={false}` view leaves the focus where it is, as `preventDefault` on `mousedown` does on a web page. Completion lists and format toolbars use it. A view with a context menu does not count: there `focusable={false}` only keeps Tab off the wrapper, and the row inside takes the focus.
- A field that the press itself focused as it went down keeps the focus. The file editor draws its text and focuses a hidden field beside it on a press. The drawn text is a `focusable={false}` view with a context menu, so without this rule the field would lose the focus at once and typing would go elsewhere.
- The right button moves the focus too, so a row whose context menu opens has the keys and gets them back when the menu closes. On a `focusable={false}` view with no Tab stop inside, such as the file editor's text, it leaves the focus, so typing goes on after its menu. The middle button does not. Touches keep the browser's own behavior.
- The focus shows no ring: the last input was the pointer, so `focus-visible:` stays off. `focus:` classes and `onFocus` do apply, as after `focus()`.

Run `node --test crates/nsh-platform-web/web/nsh.test.mjs` on the materialized engine.
