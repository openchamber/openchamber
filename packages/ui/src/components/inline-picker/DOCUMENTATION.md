# Inline pickers

## Ownership

This folder owns suggestions that open while someone types in a text field (emoji on `:`, snippets on `#` in comments) and where every such list sits, the composer's included:

- `placement.ts`: `placeCaretPopup`, the one placement rule, and `textareaCaretCoords`, which measures a caret a textarea cannot report.
- `useInlinePicker.tsx`: the host for any field that reports its own text and caret, such as the CodeMirror comment editors. It handles opening, keys, writing the choice and the portal.
- `useTextareaInlinePicker.tsx`: the same host wired to a plain `<textarea>` through native listeners, with no change to the field's props. The shared `Textarea` primitive and the hand-rolled textareas use it through `useEmojiPicker`.

A kind of suggestion is an `InlinePicker`: a match rule (where the trigger starts, and the query after it) and a list component. The list exposes `handleKeyDown` and, optionally, `hasResults`. The emoji picker lives in `components/emoji/`, the comment snippet picker in `components/comments/`.

The chat composer keeps its own trigger resolver (`chat/composer/language/triggers.ts`), because its triggers interact (commands, skills, mentions, snippets, emoji) and drive its chips. It places its lists with the same `placeCaretPopup`, through `useAutocompletePosition`.

## Adding a picker

Write the list component (the existing autocompletes are the model) and an `InlinePicker` beside it, then add it to the host's picker array: `COMMENT_PICKERS`, a field's own array for `useTextareaInlinePicker`, or a composer trigger kind. Placement, keys, the Escape and Enter precedence, writing and undo come with the host.

## Invariants

- A list rises right above the line being typed, starting at its trigger, and stays within the field's width. It drops below the line only when the room above is short of its full height and less than the room below, as near the top of the screen. The room below ends where the user can see: on the phone, at the top of the keyboard, which covers the page without shrinking the window. It may extend past the field vertically, for example over the transcript above the composer.
- It is anchored at the trigger, so it does not move while the query grows.
- Every list has the same shape, so they read as one family: 420px wide (the composer's `@` list, which also shows file paths, and its `/` list, whose command descriptions need the room, 560px; emoji, a glyph and a short name per row, 280px), a 4px inset around its rows, rows rounded one step less than the list, the description muted on one line after the name, and the scope at the end edge.
- The field's keys are untouched until the list reports results. After that, the list takes only the arrows, Ctrl+N/P, Enter, Tab and Escape, and none of them during an IME composition.
- A `typedOnly` picker opens only on typing. A paste, a drop or a caret move keeps an open list in step or closes it.
- The choice is written over the trigger and query that the field holds at that moment. If that text changed from outside while the list was open, nothing is written.
- On the phone the composer's lists take its whole width, still right above the line being typed.
- Placement uses viewport coordinates. For an above-line placement, `top` denotes the popup's bottom edge. Below-line placement uses the current caret line's bottom so a wrapped query stays clear of the list.
- Query changes trigger a fresh measurement because wrapping can move the trigger itself. The horizontal inset aligns the trigger with row text in either text direction.
- Picker arrays stay stable and their order resolves overlapping matches. A list without `hasResults` takes keys immediately; a host ignores a key when `handleKeyDown` returns true. Replacement leaves the caret after the inserted text.
- Presses inside a list preserve field focus and stay inside the field's interaction boundary so an enclosing host does not close on an outside press.
- Textarea listeners follow the current element behind the ref because a field can remount.

## Decisions

### Why at the caret and not at the field's edge

A list pinned to the field's edge can open a whole composer away from the word being typed, and the eye has to travel there and back for every suggestion. Placed at the trigger, the list sits where the person is already looking.

### Why the textarea host listens natively and not through the field's props

Wiring it through each field's `onChange`/`onKeyDown` would touch every caller of `Textarea` and keep them in step forever. Native listeners on the element see input and caret changes just as well. Keys are read on the window in the capture phase, filtered to the field, which runs before every React handler, capture ones included. So with a list open, Enter does not also send a reply, and Escape does not reach a surface around the field that closes on it.

### Why the choice is typed with `execCommand('insertText')`

It goes through the browser's own editing path, so the field's React `onChange` runs as it does for typing, and Cmd+Z undoes the choice. Writing `value` directly loses the undo step, so it is only the fallback where the command is missing.

### Why lists are portalled, into a dialog when there is one

Fields sit in glass popovers, where a nested backdrop filter renders transparent, and in panels that clip. A modal dialog treats the rest of the page as outside, so a field inside one portals its list into the dialog. A frosted panel is a containing block for `position: fixed`, so a list inside it would be placed and clipped by the panel instead of the viewport: a field in one portals into the nearest `[data-inline-picker-host]` around it, which wins over the dialog.

### Why fixed placement resets the right edge

Lists carry `inset-s-0`, which sets `right: 0` in right-to-left layouts and can override the measured left position. Fixed placement resets `right` to `auto` so the measured anchor controls placement.

### Why viewport limits also read the app's keyboard inset

The iOS app's keyboard overlays a full-height view and the app lifts its UI through `--oc-keyboard-inset`. Visual viewport height alone leaves room behind that keyboard, so the visible bottom also respects the inset owned by `lib/mobileKeyboardInsets.ts`.

### Why textarea measurement includes the rest of the word

A textarea cannot report caret coordinates, so an off-screen copy measures its layout. The copy uses the field's wrapping styles and text width excluding the scrollbar, and its marker includes the rest of the word because wrapping moves a whole word to the next line.
