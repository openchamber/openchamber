# testing: press a key of another keyboard layout

`keyboard.press` types the US layout's character, so a test could not type `п` with the key at `g`. `Headless::press_char` types any character but tells no shortcut which key it was, and `nsh/test` does not offer it.

`keyboard.typeKey(text, keys)` presses `keys` as `press` does while the layout types `text` with it. Shortcuts still match the US key. A binding of typed characters, a view's `onKeyDown` and `onKeyUp`, and a focused input get `text`. An input focused in a window that does not have the focus gets nothing, as on macOS; `press` still types into it.

Headless only: on a real platform the step rejects. Nothing in the app contains it.
