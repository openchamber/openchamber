# web-pick-takes-photo

`Picker.pickImages({ capture: true })` opens the camera of a phone's browser instead of its photo chooser.

The file input of a pick had no `capture`, so an app's "Take photo" could only offer the chooser. With the option the engine sets `capture="environment"`, the rear camera, as an app writes on its own `<input type=file>`. A desktop browser ignores the attribute and shows its file dialog.

Only the web follows the option. iOS, Android and the desktops show their photo picker as before. Without the option nothing changes, and `pickFiles` has no such option.

A test reads what was asked for as `capture` in `app.picks()`.

Run `node --test crates/nsh-platform-web/web/nsh.test.mjs` on the materialized engine ("only a pick of images that asks for the camera opens it").
