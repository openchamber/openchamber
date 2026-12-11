# Keep the editor focused when selecting text on Linux

GTK's NSH selectable areas used to grab focus as soon as the pointer selected text. That moved focus away from the input and interrupted typing and input methods. Leave an already focused NSH editor in place for a pointer selection. A transcript selection collapses the editor selection at its caret, and a new editor selection clears the transcript selection. Copy uses the latest selection.

Keyboard traversal can deliberately focus the outer selectable area. There, Select All and Copy work without a mouse. Escape clears the selection and leaves focus in place. Programmatic Select All keeps its existing focus behavior.
