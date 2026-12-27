# web-field-selection-color

A text field on a page paints its selection in its `selectionColor` (`selection:bg-*`), as native windows do. The web encoder sent that color for texts only, so every field showed the browser's blue whatever the app named.

The color travels in the field's own class as `--nsh-selection`. A field without one keeps the browser's selection, which also turns grey when the window loses focus. The letters keep their color: the engine has no color for selected text.
