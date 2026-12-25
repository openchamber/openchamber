# Text fields

`components/input.ts` puts the engine's own field on the page, through `field` of the seam (`patches/nsh/web-page-field.patch`). Input methods, Undo, paste, `maxLength` and inline chips are therefore the same code on both paths.

- `element("input")` is a holder without a box (`pg-f`). The `<input>`, `<textarea>` or editor inside it depends on the props and is replaced when the app sets a new value. Classes, attributes and handlers are on the field, and `elementOf(ref)` gives the field.
- The field has the classes `nsh-field` and `pg-in` and reports its own focus, blur, text, selection, paste and composition events. A listener on the root must not call those handlers again.
- A value is written only when the prop changes, so setting the text the field already has leaves the caret alone.
- An edit asked for inside an event of the field waits for a microtask: Chrome refuses `execCommand` inside another one.
- While someone types, do not add, remove or replace text nodes anywhere in the page from the field's events. Chrome ends its typing step there and Undo then goes a letter at a time. Change the `data` of a text node that is already there, as the size and caret copies do.
